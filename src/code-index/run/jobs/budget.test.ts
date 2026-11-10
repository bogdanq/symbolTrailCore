import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { it, type TestContext } from "node:test";
import { semanticJobs } from "../resolve/scheduling.ts";
import { gitJobCap } from "../../git/job-pool.ts";
import { jobCap, withJobBudget } from "./pool.ts";

function environment(test: TestContext) {
  const previous = process.env.FILEGRAPH_JOBS;
  const previousGit = process.env.FILEGRAPH_GIT_JOBS;
  const previousTsc = process.env.FILEGRAPH_TSC_JOBS;
  process.env.FILEGRAPH_JOBS = "8";
  process.env.FILEGRAPH_GIT_JOBS = "8";
  process.env.FILEGRAPH_TSC_JOBS = "8";

  test.after(() => {
    for (const [name, value] of [
      ["FILEGRAPH_JOBS", previous],
      ["FILEGRAPH_GIT_JOBS", previousGit],
      ["FILEGRAPH_TSC_JOBS", previousTsc],
    ]) {
      if (value === undefined) delete process.env[name!];

      else process.env[name!] = value;
    }
  });
}

it("applies the scoped command budget to parse, semantic and explicit Git caps without env mutation", async (test) => {
  environment(test);
  assert.equal(jobCap(), 8);
  assert.equal(gitJobCap(), 8);

  const result = await withJobBudget(2, async () => {
    assert.equal(jobCap(), 2);
    assert.equal(semanticJobs(), 2);
    assert.equal(gitJobCap(), 2);
    await setImmediate();
    assert.equal(jobCap(), 2);
    assert.equal(process.env.FILEGRAPH_JOBS, "8");
    assert.equal(process.env.FILEGRAPH_GIT_JOBS, "8");

    return "finished";
  });

  assert.equal(result, "finished");
  assert.equal(jobCap(), 8);
  assert.equal(gitJobCap(), 8);
});

it("keeps concurrent asynchronous scopes and the caller isolated", async (test) => {
  environment(test);
  let release!: () => void;

  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  const first = withJobBudget(2, async () => {
    await held;
    await setImmediate();

    return [jobCap(), semanticJobs(), gitJobCap()];
  });

  const second = withJobBudget(5, async () => {
    await held;
    await setImmediate();

    return [jobCap(), semanticJobs(), gitJobCap()];
  });

  assert.equal(jobCap(), 8);
  release();

  assert.deepEqual(await Promise.all([first, second]), [
    [2, 2, 2],
    [5, 5, 5],
  ]);

  assert.equal(jobCap(), 8);
});

it("nested scopes only tighten the inherited budget and restore it after exit", async (test) => {
  environment(test);

  await withJobBudget(4, async () => {
    assert.equal(jobCap(), 4);

    await withJobBudget(2, async () => {
      assert.equal(withJobBudget(7, jobCap), 2);
      await setImmediate();
      assert.equal(jobCap(), 2);
    });

    assert.equal(jobCap(), 4);
  });

  assert.equal(jobCap(), 8);
});

it("preserves a lower explicit caller cap and restores state after failures", async (test) => {
  environment(test);
  process.env.FILEGRAPH_JOBS = "1";
  assert.equal(withJobBudget(4, jobCap), 1);
  process.env.FILEGRAPH_JOBS = "8";

  assert.throws(
    () =>
      withJobBudget(2, () => {
        throw new Error("synchronous failure");
      }),
    /synchronous failure/,
  );

  await assert.rejects(
    withJobBudget(2, async () => {
      await setImmediate();

      throw new Error("asynchronous failure");
    }),
    /asynchronous failure/,
  );

  assert.equal(jobCap(), 8);
});

it("rejects invalid scoped limits before invoking the action", () => {
  let called = false;

  for (const limit of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(
      () =>
        withJobBudget(limit, () => {
          called = true;
        }),
      RangeError,
    );
  }

  assert.equal(called, false);
});
