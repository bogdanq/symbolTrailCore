import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { PARALLEL, assertCatalogsEqual } from "./resolve-fixture.ts";
import { selectedFixture } from "./resolve-selected-seeds-fixture.ts";

export async function selectedSeeds(test: TestContext, extension: string) {
  const { apps, directories, roots, seedFacts, seedBefore, seedCards } =
    selectedFixture(test, extension);

  for (const name of apps) {
    fs.writeFileSync(
      path.join(directories[name]!, `entry.${extension}`),
      'import { make } from "@x/lib";\nmake().exact();\nmake().exact();',
    );
  }

  const { snapshots } = buildRepoIndex(roots, createJavascriptPack);
  const original = structuredClone(snapshots);

  const options = {
    seedFacts,
    resolveOnly: {
      lib: new Set<string>(),
      ...Object.fromEntries(
        apps.map((name) => [name, new Set([`entry.${extension}`])]),
      ),
    },
  };

  const serial = buildFactsMaps(snapshots, options);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    options,
    PARALLEL,
  );

  assertCatalogsEqual(parallel, serial);
  assert.deepEqual(seedFacts, seedBefore);
  assert.deepEqual(snapshots, original);

  for (const name of Object.keys(seedFacts)) {
    assert.deepEqual(libCards(seedFacts[name]!), seedCards[name]);
  }

  assert.deepEqual(parallel.lib, seedFacts.lib);

  for (const name of apps) {
    assert.deepEqual(
      parallel[name]![`stable.${extension}`],
      seedFacts[name]![`stable.${extension}`],
    );

    assert.equal(libCards(parallel[name]!).length, 2);

    assert.deepEqual(
      libCards(parallel[name]!).filter((card) => card.signature == null),
      [
        {
          pkg: "outside",
          name: "external",
          symbol: "index.d.ts/external().",
        },
      ],
    );

    const calls = parallel[name]![`entry.${extension}`]!.facts.filter(
      (fact) => fact.role === "call" && fact.name === "exact",
    );

    assert.equal(calls.length, 2);

    for (const call of calls) {
      assert.equal(call.origin?.repo, "lib");
      assert.ok(call.origin?.symbol);
    }
  }
}
