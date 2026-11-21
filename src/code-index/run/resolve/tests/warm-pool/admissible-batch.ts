import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { WORKER_BASE_BYTES } from "../../pool/warm-memory.ts";
import { fixture } from "./fixtures.ts";

export async function admissibleBatch(test: TestContext) {
  const f = fixture(test, ["one", "two", "three", "four"]);
  const memory = process.memoryUsage();

  const budget =
    memory.heapUsed + memory.external + WORKER_BASE_BYTES + 32 * 1024 * 1024;

  const owner = f.pool({ jobs: 4, memoryBytes: budget });
  const initial = await f.run(owner);
  assert.equal(Object.keys(initial).length, 4);
  assert.ok(owner.stats.created > 0 && owner.stats.created < 4);
  assert.ok(owner.stats.peakReservedBytes <= budget);
  assert.deepEqual(await f.run(owner), initial);
  assert.ok(owner.stats.evicted > 0);
  assert.ok(owner.stats.estimatedBytes <= budget);

  const emit = Worker.prototype.emit;

  const telemetry = test.mock.method(
    Worker.prototype,
    "emit",
    function (this: Worker, event: string | symbol, ...args: unknown[]) {
      const message = args[0];

      if (
        event === "message" &&
        message &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "ready" &&
        "usage" in message &&
        message.usage &&
        typeof message.usage === "object"
      )
        args[0] = {
          ...message,
          usage: { ...message.usage, heapBytes: budget + 1 },
        };

      return emit.call(
        this,
        event,
        ...args,
      );
    },
  );

  await assert.rejects(f.run(owner), /exceeded its memory reservation/);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.active, 0);
  telemetry.mock.restore();
  assert.deepEqual(await f.run(owner), initial);
}
