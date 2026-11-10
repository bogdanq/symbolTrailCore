import assert from "node:assert/strict";
import { createSemanticQueue } from "../../job-queue.ts";
import { PayloadWindow } from "../../payload-window.ts";
import type { SemanticJob } from "../../protocol.ts";
import { createWorkerDispatcher } from "../../worker-dispatch.ts";
import { Channel } from "./fixtures.ts";

export function disabledTelemetry() {
  const channel = new Channel();

  const job: SemanticJob = {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    facts: [],
    imports: new Map(),
    libs: [],
  };

  const queue = createSemanticQueue(
    [job],
    1,
    "roots",
  );

  const flow = new PayloadWindow();
  let completed = false;
  let failure: unknown;

  const dispatcher = createWorkerDispatcher(
    channel,
    0,
    queue,
    {
      stopped: () => false,
      completed: () => completed,
      ready() {},
      done() {
        completed = true;
      },
      observe() {},
      fail(error) {
        failure = error;
      },
    },
    0,
    undefined,
    { flow },
  );

  channel.emit("message", { type: "ready" });
  dispatcher.dispatch();

  channel.emit("message", {
    type: "done",
    result: {
      seq: 0,
      libs: [],
      elapsedMs: 0,
      get facts(): never {
        throw new Error("Unexpected telemetry payload traversal");
      },
    },
  });

  assert.equal(failure, undefined);
  assert.equal(completed, true);
  assert.equal(flow.stats().activePayloadBytes, 0);
  assert.equal(flow.stats().maximumResultBytes, 0);
  dispatcher.dispose();
}
