import { it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createBuildQueue } from "../src/code-index/run/watch/queue.ts";

it("coalesces saves, serializes builds and retains events received during work", async () => {
  const batches: string[][] = [];
  let release = () => {};
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queue = createBuildQueue(
    async (changes) => {
      batches.push([...changes]);

      if (batches.length === 1) await blocked;
    },
    (error) => {
      throw error;
    },
    { debounceMs: 10 },
  );

  try {
    queue.add("a.js");
    queue.add("a.js");
    queue.add("b.js");
    queue.flush();
    await delay(0);
    assert.deepEqual(batches, [["a.js", "b.js"]]);
    queue.add("c.js");
    queue.flush();
    await delay(20);
    assert.equal(batches.length, 1);
    release();

    for (let retry = 0; batches.length < 2 && retry < 100; retry += 1) await delay(10);

    assert.deepEqual(batches, [["a.js", "b.js"], ["c.js"]]);
  } finally {
    release();
    await queue.close();
  }
});

it("retries failed work without dropping new events and cancels retries on close", async () => {
  const batches: string[][] = [];
  const errors: unknown[] = [];
  const queue = createBuildQueue(
    async (changes) => {
      batches.push([...changes]);

      if (batches.length === 1) throw new Error("failed build");
    },
    (error) => errors.push(error),
    { debounceMs: 10, retryMs: 20 },
  );

  queue.add("a.js");
  queue.flush();
  await delay(0);
  queue.add("b.js");

  for (let retry = 0; batches.length < 2 && retry < 100; retry += 1) await delay(10);

  assert.equal(errors.length, 1);
  assert.deepEqual(new Set(batches[1]), new Set(["a.js", "b.js"]));
  queue.add("cancelled.js");
  await queue.close();
  await delay(30);
  assert.equal(batches.length, 2);
});
