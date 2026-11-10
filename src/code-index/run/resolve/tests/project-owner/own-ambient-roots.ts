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

export async function ownAmbientRoots(test: TestContext, extension: string) {
  const directory = ambientProject(extension);

  const pool = new WarmSemanticPool({ jobs: 2, memoryBytes: 1024 ** 3 });

  test.after(async () => {
    await pool.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const snapshots = buildRepoIndex(
    [{ name: "typed", path: directory, alias: "typed" }],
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

  assert.deepEqual(result, buildFactsMaps(snapshots));

  const configured = delivered.find((context) =>
    Object.values(context.projects ?? {}).some((project) => project.configFile),
  );

  assert.ok(configured?.snapshots[0]!.fileMap["types/custom/index.d.ts"]);
  assert.equal(configured?.snapshots[0]!.fileMap["unrelated.ts"], undefined);

  const call = result.typed![`index.${extension}`]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(call?.origin?.file, "types/custom/index.d.ts");
}

function ambientProject(extension: string): string {
  const directory = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "own-type-roots-")),
  );

  fs.mkdirSync(path.join(directory, "types/custom"), { recursive: true });

  fs.writeFileSync(
    path.join(directory, `index.${extension}`),
    "export const value = globalFactory().precise();",
  );

  fs.writeFileSync(
    path.join(directory, "unrelated.ts"),
    "export const unrelated = 1;",
  );

  fs.writeFileSync(
    path.join(directory, "types/custom/index.d.ts"),
    "declare function globalFactory(): { precise(): number; };",
  );

  fs.writeFileSync(
    path.join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noLib: true,
        allowJs: true,
        types: ["custom"],
        typeRoots: ["./types"],
      },
      files: [`index.${extension}`],
    }),
  );

  return directory;
}
