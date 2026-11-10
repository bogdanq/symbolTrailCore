import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import type { TestContext } from "node:test";
import type { Worker } from "node:worker_threads";
import Piscina from "piscina";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";

type ParsePool = Piscina<WorkerJob, WorkerResult>;

export function observeCancellation(test: TestContext, signal: AbortSignal) {
  const workers = new Set<Worker>();
  const run = Piscina.prototype.run;
  const destroy = Piscina.prototype.destroy;
  let started!: () => void;

  const submitted = new Promise<void>((resolve) => {
    started = resolve;
  });

  const state = { destroys: 0, observing: true };

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: ParsePool, task: WorkerJob) {
      if (state.observing) {
        assert.equal(getEventListeners(signal, "abort").length, 1);

        for (const worker of this.threads) workers.add(worker);

        started();
      }

      return run.call(this, task);
    },
  );

  test.mock.method(
    Piscina.prototype,
    "destroy",
    function (this: ParsePool) {
      if (state.observing) state.destroys += 1;

      return destroy.call(this);
    },
  );

  return { workers, state, submitted };
}
