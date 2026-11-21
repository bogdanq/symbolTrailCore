import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { prepareFactsMaps } from "../../../../fact-graph/builder/prepare.ts";
import { contextOf, jobsOf } from "../../jobs.ts";
import { runWorkers } from "../../worker-pool.ts";
import { fixture } from "./fixtures.ts";

export async function invalidJobRecovery(test: TestContext) {
  const { snapshots } = fixture(test, {
    first: {
      "index.ts": "function make() { return { first() {} }; }\nmake().first();",
    },
    second: {
      "index.ts":
        "function make() { return { second() {} }; }\nmake().second();",
    },
  });

  const prepared = prepareFactsMaps(snapshots);
  const context = contextOf(snapshots, prepared.catalog);
  const jobs = jobsOf(snapshots, prepared);

  const invalid = jobs.map((job, index) =>
    index === 0 ? { ...job, fileId: "missing.ts" } : job,
  );

  await assert.rejects(
    runWorkers(
      context,
      invalid,
      2,
      { jobs: 2, executor: "threads" },
    ),
    /Unknown semantic file/,
  );

  const output = await runWorkers(
    context,
    jobs,
    2,
    { jobs: 2, executor: "threads" },
  );

  assert.equal(output.size, jobs.length);

  for (const job of jobs) {
    const result = output.get(job.seq)!;
    assert.ok(result.facts);

    assert.ok(
      result.facts.some(
        (fact) => fact.role === "call" && fact.name === job.name && fact.origin,
      ),
    );
  }
}
