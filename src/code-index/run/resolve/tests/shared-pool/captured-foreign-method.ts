import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { prepareFactsMaps } from "../../../../fact-graph/builder/prepare.ts";
import { createSharedFiles } from "../../../../ts-runtime/shared-files.ts";
import { contextOf, jobsOf } from "../../jobs.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { runWorkers } from "../../worker-pool.ts";
import { fixture } from "./fixtures.ts";

export async function capturedForeignMethod(test: TestContext) {
  const { directory, snapshots, paths } = fixture(test, {
    provider: {
      "index.ts": "export function make() { return { precise() {} }; }",
    },
    app: {
      "index.ts": 'import { make } from "@shared/provider";\nmake().precise();',
      "extra.ts": 'import { make } from "@shared/provider";\nmake().precise();',
    },
  });

  const baseline = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

  const expected = baseline.app!["index.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  )?.origin;

  assert.equal(expected?.repo, "provider");
  assert.ok(expected?.symbol);

  const prepared = prepareFactsMaps(snapshots);
  const context = contextOf(snapshots, prepared.catalog);
  context.sharedFiles = createSharedFiles(paths);
  const jobs = jobsOf(snapshots, prepared);

  fs.writeFileSync(
    path.join(directory, "provider/index.ts"),
    "export function make() { return { changed() {} }; }",
  );

  const output = await runWorkers(
    context,
    jobs,
    3,
    { jobs: 3, schedule: "files" },
  );

  const job = jobs.find(
    (candidate) => candidate.name === "app" && candidate.fileId === "index.ts",
  )!;

  const result = output.get(job.seq)!;
  assert.ok(result.facts);

  const actual = result.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  )?.origin;

  assert.deepEqual(actual, expected);
  assert.equal(output.size, jobs.length);
}
