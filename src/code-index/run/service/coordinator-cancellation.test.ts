import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { BUDGET, gate, request } from "./coordinator-fixture.ts";
import { IndexCoordinator } from "./coordinator.ts";

it("cancels only one subscriber while another still needs the computation", async () => {
  const held = gate();
  let activeSignal: AbortSignal | undefined;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async (_input, signal) => {
      activeSignal = signal;
      await held.promise;
    },
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  const second = await coordinator.submit(
    request(),
    "second",
    () => undefined,
  );

  const cancelled = assert.rejects(first.done, { name: "AbortError" });
  first.cancel();
  first.cancel();
  await cancelled;
  assert.equal(activeSignal?.aborted, false);
  assert.equal(coordinator.stats().subscribers, 1);
  held.release();
  await second.done;
  await coordinator.close();
});

it("removes a queued job after its last cancellation without executing it", async () => {
  const held = gate();
  const calls: string[] = [];

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async (input) => {
      calls.push(input.world);
      await held.promise;
    },
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  const second = await coordinator.submit(
    request("queued"),
    "second",
    () => undefined,
  );

  const cancelled = assert.rejects(second.done, { name: "AbortError" });
  second.cancel();
  await cancelled;
  assert.equal(coordinator.stats().queued, 0);
  held.release();
  await first.done;
  assert.deepEqual(calls, ["app"]);
  await coordinator.close();
});

it("aborts the last active subscription and waits for its executor to drain", async () => {
  const drain = gate();
  const replacement = gate();
  const signals: AbortSignal[] = [];

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async (_input, signal) => {
      signals.push(signal);
      await (signals.length === 1 ? drain.promise : replacement.promise);
    },
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  await setImmediate();
  const cancelled = assert.rejects(first.done, { name: "AbortError" });
  first.cancel();
  await cancelled;
  assert.equal(signals[0]!.aborted, true);

  const next = await coordinator.submit(
    request(),
    "next",
    () => undefined,
  );

  assert.notEqual(next.jobId, first.jobId);
  await setImmediate();
  assert.equal(signals.length, 1);
  assert.equal(coordinator.stats().active, 1);
  assert.equal(coordinator.stats().queued, 1);
  drain.release();
  await setImmediate();
  assert.equal(signals.length, 2);
  assert.equal(signals[1]!.aborted, false);
  replacement.release();
  await next.done;
  await coordinator.close();
});

it("continues the queue after an undefined rejection", async () => {
  const held = gate();
  const calls: string[] = [];

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same",
    execute: async (input) => {
      calls.push(input.world);

      if (input.world === "failure") {
        await held.promise;

        throw undefined;
      }
    },
  });

  const failed = await coordinator.submit(
    request("failure"),
    "failed",
    () => undefined,
  );

  const rejected = assert.rejects(
    failed.done,
    (error: unknown) => error === undefined,
  );

  const next = await coordinator.submit(
    request("next"),
    "next",
    () => undefined,
  );

  held.release();
  await Promise.all([rejected, next.done]);
  assert.deepEqual(calls, ["failure", "next"]);
  await coordinator.close();
});
