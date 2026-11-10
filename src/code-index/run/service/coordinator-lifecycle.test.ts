import assert from "node:assert/strict";
import { it } from "node:test";
import { BUDGET, gate, request } from "./coordinator-fixture.ts";
import { IndexCoordinator } from "./coordinator.ts";
import type { IndexServiceEvent } from "./types.ts";

it("isolates disconnected emitters and bounds the output replay", async () => {
  const held = gate();
  const started = gate();
  const received: IndexServiceEvent[] = [];

  let output:
    | ((event: Extract<IndexServiceEvent, { type: "output" }>) => void)
    | undefined;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async (_input, _signal, emit) => {
      output = emit;
      emit({ type: "output", stream: "stderr", text: "я".repeat(80 * 1024) });
      started.release();
      await held.promise;
    },
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  await started.promise;

  const second = await coordinator.submit(
    request(),
    "second",
    (event) => received.push(event),
  );

  const replay = received.filter((event) => event.type === "output");

  assert.ok(replay.length > 0);

  assert.ok(
    replay.reduce((sum, event) => sum + Buffer.byteLength(event.text), 0) <=
      64 * 1024,
  );

  assert.ok(replay.every((event) => !event.text.includes("�")));

  const broken = await coordinator.submit(
    request(),
    "broken",
    (event) => {
      if (event.type === "output" && event.text === "disconnect")
        throw new Error("transport disconnected");
    },
  );

  const rejected = assert.rejects(broken.done, /transport disconnected/);
  output!({ type: "output", stream: "stdout", text: "disconnect" });
  await rejected;
  assert.equal(coordinator.stats().subscribers, 2);
  held.release();
  await Promise.all([first.done, second.done]);
  await coordinator.close();
});

it("closes all subscriptions, drains active work and rejects later submissions", async () => {
  const held = gate();

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async () => held.promise,
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  const next = await coordinator.submit(
    request("queued"),
    "next",
    () => undefined,
  );

  const cancelled = Promise.all([
    assert.rejects(first.done, { name: "AbortError" }),
    assert.rejects(next.done, { name: "AbortError" }),
  ]);

  const closed = coordinator.close();
  await cancelled;

  await assert.rejects(
    coordinator.submit(
      request(),
      "later",
      () => undefined,
    ),
    /closed/,
  );

  held.release();
  await closed;
  assert.equal(coordinator.stats().active, 0);
  await coordinator.close();
});
