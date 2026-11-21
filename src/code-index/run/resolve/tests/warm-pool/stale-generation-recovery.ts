import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { withRunSignal } from "../../../jobs/cancellation.ts";
import { fixture } from "./fixtures.ts";

export async function staleGenerationRecovery(test: TestContext) {
  const f = fixture(test);
  const owner = f.pool();
  const workers = new Set<Worker>();
  const post = Worker.prototype.postMessage;
  let cancel: AbortController | undefined;
  let injected = false;

  test.mock.method(
    Worker.prototype,
    "postMessage",
    function (this: Worker, ...args: Parameters<Worker["postMessage"]>) {
      const message: unknown = args[0];

      if (message && typeof message === "object" && "type" in message) {
        if (message.type === "init") workers.add(this);

        if (
          message.type === "job" &&
          "generation" in message &&
          typeof message.generation === "number"
        ) {
          if (message.generation > 1 && !injected) {
            injected = true;

            this.emit("message", {
              type: "done",
              generation: message.generation - 1,
              result: { seq: -1, facts: [], libs: [], elapsedMs: 0 },
            });
          }

          cancel?.abort(new Error("cancel warm generation"));
        }
      }

      return post.apply(this, args);
    },
  );

  const initial = await f.run(owner);
  assert.deepEqual(await f.run(owner), initial);
  assert.equal(injected, true);

  for (const worker of workers)
    assert.equal(worker.listenerCount("message"), 0);

  const crashed = [...workers][0]!;
  await crashed.terminate();
  assert.deepEqual(await f.run(owner), initial);
  cancel = new AbortController();

  await assert.rejects(
    withRunSignal(cancel.signal, () => f.run(owner)),
    /cancel warm generation/,
  );

  assert.equal(owner.stats.workers, 0);
  cancel = undefined;
  assert.deepEqual(await f.run(owner), initial);
}
