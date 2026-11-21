import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { WarmSlot } from "../../pool/warm-slot.ts";
import { fixture } from "./fixtures.ts";

export async function partialAcquisitionFailure(test: TestContext) {
  const f = fixture(test);
  const failure = new Error("second Worker constructor failed");
  const started: WarmSlot[] = [];
  let fail = true;

  const owner = f.pool({
    createSlot(charge, heapBytes) {
      if (fail && started.length === 1) {
        fail = false;

        throw failure;
      }

      const slot = new WarmSlot(charge, heapBytes);
      started.push(slot);

      return slot;
    },
  });

  await assert.rejects(f.run(owner), (error: unknown) => error === failure);
  assert.equal(started.length, 1);
  assert.equal(started[0]!.worker.threadId, -1);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.active, 0);
  assert.equal(Object.keys(await f.run(owner)).length, 2);
}
