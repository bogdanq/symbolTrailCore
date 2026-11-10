import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { PARALLEL, fixtureRepos, outsidePackage } from "./resolve-fixture.ts";

export async function failedWorker(test: TestContext) {
  const directories = fixtureRepos(
    test,
    Object.fromEntries(
      ["left", "right"].map((name) => [
        name,
        {
          ...outsidePackage(),
          "maker.ts": "export function make() { return { exact() {} }; }",
          "entry.ts": 'import { make } from "./maker";\nmake().exact();',
          "stable.ts": 'import { external } from "outside";\nexternal(1);',
        },
      ]),
    ),
  );

  const { snapshots } = buildRepoIndex(
    Object.entries(directories).map(([name, root]) => ({ name, path: root })),
    createJavascriptPack,
  );

  const seedFacts = buildFactsMaps(snapshots);
  const seedBefore = structuredClone(seedFacts);
  const snapshotsBefore = structuredClone(snapshots);

  const cardsBefore = Object.fromEntries(
    Object.entries(seedFacts).map(([name, facts]) => [name, libCards(facts)]),
  );

  const workerPath = path.join(
    path.dirname(directories.left!),
    "bad-worker.mjs",
  );

  fs.writeFileSync(workerPath, "process.exit(1);\n");

  await assert.rejects(
    buildFactsMapsInParallel(
      snapshots,
      {
        seedFacts,
        resolveOnly: {
          left: new Set(["entry.ts"]),
          right: new Set(["entry.ts"]),
        },
      },
      { ...PARALLEL, workerURL: pathToFileURL(workerPath) },
    ),
    /Semantic worker exited before completion: 1/,
  );

  assert.deepEqual(seedFacts, seedBefore);
  assert.deepEqual(snapshots, snapshotsBefore);

  for (const name of Object.keys(seedFacts)) {
    assert.deepEqual(libCards(seedFacts[name]!), cardsBefore[name]);
  }
}
