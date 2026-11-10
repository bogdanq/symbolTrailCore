import assert from "node:assert/strict";
import os from "node:os";
import { it } from "node:test";
import { jobCap, mapPool } from "./pool.ts";

it("reserves one available CPU and preserves an explicit job budget", (test) => {
  const previous = process.env.FILEGRAPH_JOBS;

  test.mock.method(
    os,
    "availableParallelism",
    () => 7,
  );

  try {
    delete process.env.FILEGRAPH_JOBS;
    assert.equal(jobCap(), 6);
    process.env.FILEGRAPH_JOBS = "3.8";
    assert.equal(jobCap(), 3);
    process.env.FILEGRAPH_JOBS = "invalid";
    assert.equal(jobCap(), 1);
    delete process.env.FILEGRAPH_JOBS;

    test.mock.method(
      os,
      "availableParallelism",
      () => 1,
    );

    assert.equal(jobCap(), 1);
  }

  finally {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;
  }
});

it("stops queued work and drains active tasks before reporting the first error", async () => {
  const failure = new Error("first task failed");
  const started: number[] = [];
  let rejectFirst!: (error: Error) => void;
  let releaseSecond!: () => void;
  let settled = false;

  const first = new Promise<void>((_resolve, reject) => {
    rejectFirst = reject;
  });

  const second = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });

  const running = mapPool(
    [0, 1, 2, 3],
    2,
    async (item) => {
      started.push(item);
      await (item === 0 ? first : second);

      return item;
    },
  );

  void running.catch(() => {
    settled = true;
  });

  try {
    assert.deepEqual(started, [0, 1]);
    rejectFirst(failure);
    await new Promise<void>((resolve) => setImmediate(resolve));

    assert.equal(
      settled,
      false,
      "active tasks must finish before rejection",
    );
  }

  finally {
    releaseSecond();
    await assert.rejects(running, (error: unknown) => error === failure);
  }

  assert.deepEqual(
    started,
    [0, 1],
    "queued tasks must not start after failure",
  );
});

it("keeps input order when tasks finish out of order", async () => {
  let releaseFirst!: () => void;

  const first = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const result = await mapPool(
    [0, 1, 2],
    2,
    async (item) => {
      if (item === 0) await first;

      else if (item === 2) releaseFirst();

      return item;
    },
  );

  assert.deepEqual(result, [0, 1, 2]);
});

it("passes undefined items to the task without dropping the remaining queue", async () => {
  const started: (number | undefined)[] = [];

  const result = await mapPool(
    [undefined, 1, 2],
    1,
    async (item, index) => {
      started.push(item);

      return item ?? index;
    },
  );

  assert.deepEqual(started, [undefined, 1, 2]);
  assert.deepEqual(result, [0, 1, 2]);
});
