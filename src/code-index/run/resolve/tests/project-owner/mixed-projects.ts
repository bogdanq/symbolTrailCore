import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFactsMaps } from "../../../../fact-graph/builder/build.ts";
import { buildRepoIndex } from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { WarmSemanticPool } from "../../pool/warm-pool.ts";
import { withWarmSemanticPool } from "../../pool/warm-scope.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { observeContexts } from "./fixtures.ts";

export async function mixedProjects(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mixed-ts-owners-"));
  fs.mkdirSync(path.join(directory, "configured"));

  const files = {
    "ambient.ts":
      "function globalFactory() { return { precise() { return 1; } }; }",
    "index.ts": "export const value = globalFactory().precise();",
    "unrelated.ts": "export const unrelated = 1;",
    "configured/local.ts":
      "export function make() { return { precise() { return 2; } }; }",
    "configured/index.ts":
      'import { make } from "./local"; export const value = make().precise();',
    "configured/tsconfig.json": JSON.stringify({
      compilerOptions: { noLib: true, types: [] },
      include: ["*.ts"],
    }),
  };

  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(directory, file), text);

  const pool = new WarmSemanticPool({ jobs: 2, memoryBytes: 1024 ** 3 });

  test.after(async () => {
    await pool.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const snapshots = buildRepoIndex(
    [{ name: "mixed", path: directory }],
    createJavascriptPack,
  ).snapshots;

  const delivered = observeContexts(test);

  const result = await withWarmSemanticPool(pool, () =>
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, executor: "threads" },
    ),
  );

  assert.equal(pool.stats.programsCreated, 2);
  assert.deepEqual(result, buildFactsMaps(snapshots));

  const configured = delivered.find((context) =>
    Object.values(context.projects ?? {}).some((project) => project.configFile),
  );

  assert.ok(configured);

  assert.deepEqual(Object.keys(configured.snapshots[0]!.fileMap).sort(), [
    "configured/index.ts",
    "configured/local.ts",
  ]);

  assert.deepEqual(Object.keys(configured.declarations.mixed!).sort(), [
    "configured/index.ts",
    "configured/local.ts",
  ]);

  const call = result.mixed!["index.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(call?.origin?.file, "ambient.ts");
}
