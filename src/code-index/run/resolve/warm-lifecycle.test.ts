import assert from "node:assert/strict";
import { it } from "node:test";
import { withRunSignal } from "../jobs/cancellation.ts";
import { WarmSlot } from "./pool/warm-slot.ts";
import { fixture } from "./tests/warm-pool/fixtures.ts";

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
