import assert from "node:assert/strict";
import { it } from "node:test";
import { withRunSignal } from "../jobs/cancellation.ts";
import { WarmSlot } from "./pool/warm-slot.ts";
import { fixture } from "./tests/warm-pool/fixtures.ts";
import { PersistentTscSessions } from "../../fact-graph/semantic/persistent-session.ts";
import type { SemanticResponse, SemanticUsage } from "./protocol.ts";

function gate() {
  let release: (() => void) | undefined;

  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  if (!release) throw new Error("Gate did not initialize");

  return { promise, release };
}

it("evicts a warm owner cancelled while its generation release is pending", async (test) => {
  const f = fixture(test, ["app"]);
  const owner = f.pool();
  const entered = gate();
  const proceed = gate();
  const slots: WarmSlot[] = [];
  const release = WarmSlot.prototype.release;
  const controller = new AbortController();
  const reason = new Error("cancel during generation release");

  test.mock.method(
    WarmSlot.prototype,
    "release",
    async function (
      this: WarmSlot,
      observe: Parameters<WarmSlot["release"]>[0],
    ) {
      slots.push(this);
      entered.release();
      await proceed.promise;

      return release.call(this, observe);
    },
  );

  const running = withRunSignal(controller.signal, () => f.run(owner));

  const rejected = assert.rejects(
    running,
    (error: unknown) => error === reason,
  );

  await entered.promise;
  controller.abort(reason);
  proceed.release();
  await rejected;
  assert.ok(slots.length > 0);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.active, 0);

  for (const slot of slots) assert.equal(slot.worker.threadId, -1);

  assert.ok((await f.run(owner)).app?.["index.ts"]?.facts.length);
});

it("closes pending admission without creating a worker after the pool is closed", async (test) => {
  const f = fixture(test, ["app"]);
  const entered = gate();
  const proceed = gate();
  let retained = 2 ** 40;
  const slots: WarmSlot[] = [];

  const owner = f.pool({
    retainedWorkerBytes: () => retained,
    trimOtherWorkers: async () => {
      entered.release();
      await proceed.promise;
      retained = 0;
    },
    createSlot(charge, heapBytes) {
      const slot = new WarmSlot(charge, heapBytes);
      slots.push(slot);

      return slot;
    },
  });

  const running = f.run(owner);
  const rejected = assert.rejects(running, /Warm TS pool is not available/);
  await entered.promise;
  const closing = owner.close();
  proceed.release();
  await closing;
  await rejected;
  assert.equal(slots.length, 0);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.active, 0);
});

it("preserves a trimmer failure after partial acquisition and drains its worker", async (test) => {
  const f = fixture(test);
  const failure = new Error("parse pool cleanup failed");
  const slots: WarmSlot[] = [];
  let retained = 0;

  const owner = f.pool({
    retainedWorkerBytes: () => retained,
    trimOtherWorkers: async () => {
      retained = 0;
      throw failure;
    },
    createSlot(charge, heapBytes) {
      const slot = new WarmSlot(charge, heapBytes);
      slots.push(slot);
      retained = 2 ** 40;

      return slot;
    },
  });

  await assert.rejects(f.run(owner), (error: unknown) => error === failure);
  assert.equal(slots.length, 1);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.active, 0);
  assert.equal(slots[0]?.worker.threadId, -1);
});

it("observes matching release events once up to the released barrier", async (test) => {
  const slot = new WarmSlot(0, 64 * 1024 ** 2);
  slot.generation = 3;
  test.after(() => slot.close(true));

  const usage: SemanticUsage = {
    heapBytes: 123,
    externalBytes: 0,
    sessions: new PersistentTscSessions(1).statistics,
  };

  const closed: SemanticResponse = {
    type: "context",
    name: "app",
    phase: "close",
    generation: slot.generation,
    usage,
  };

  const released: SemanticResponse = {
    type: "released",
    generation: slot.generation,
    usage: { ...usage, heapBytes: 456 },
  };

  test.mock.method(
    slot.worker,
    "postMessage",
    (message: unknown) => {
      assert.ok(message && typeof message === "object" && "type" in message);
      assert.equal(message.type, "release");

      slot.worker.emit("message", {
        ...closed,
        generation: slot.generation - 1,
      });

      slot.worker.emit("message", closed);
      slot.worker.emit("message", released);
      slot.worker.emit("message", closed);
      slot.worker.emit("message", released);
    },
  );

  const observed: SemanticResponse[] = [];
  await slot.release((_owner, event) => observed.push(event));
  assert.deepEqual(observed, [closed, released]);
  assert.equal(slot.worker.listenerCount("message"), 0);
  assert.equal(slot.busy, false);
});

it("rejects a release observer failure and removes the release listener", async (test) => {
  const slot = new WarmSlot(0, 64 * 1024 ** 2);
  const failure = new Error("release profile observation failed");
  test.after(() => slot.close(true));

  test.mock.method(
    slot.worker,
    "postMessage",
    () => {
      slot.worker.emit("message", {
        type: "context",
        name: "app",
        phase: "close",
        generation: slot.generation,
      });
    },
  );

  await assert.rejects(
    slot.release(() => {
      throw failure;
    }),
    (error: unknown) => error === failure,
  );

  assert.equal(slot.worker.listenerCount("message"), 0);
});
