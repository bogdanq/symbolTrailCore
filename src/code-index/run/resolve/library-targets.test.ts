/** Воркеры и seed сохраняют внешние цели без обязательных сигнатур. */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { createFixture } from "../../../test/fixtures.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { libCards } from "../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import { buildFileGraph } from "../../file-graph/build.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

function assertEqual(
  actual: Record<string, FactsMap>,
  expected: Record<string, FactsMap>,
): void {
  assert.deepEqual(actual, expected);
  assert.deepEqual(libCards(appFacts(actual)), libCards(appFacts(expected)));
}

function appFacts(maps: Record<string, FactsMap>): FactsMap {
  assert.ok(maps.app, "app facts");

  return maps.app;
}

function fileTargets(factsMap: FactsMap, file: string) {
  const cards = libCards(factsMap);
  const entry = factsMap[file];

  assert.ok(entry, `facts for ${file}`);

  return entry.facts.map((fact) => {
    if (!fact.lib) return fact;

    assert.ok(fact.lib.i != null, `${fact.name} card index`);

    return { ...fact, lib: cards[fact.lib.i] };
  });
}

function assertSignaturelessRefs(factsMap: FactsMap, file: string): void {
  const cards = libCards(factsMap);
  const entry = factsMap[file];

  assert.ok(entry, `facts for ${file}`);

  const refs = entry.facts.filter((fact) => fact.role === "ref");

  assert.ok(refs.length > 0);

  for (const ref of refs) {
    assert.equal(ref.lib?.pkg, "outside");
    assert.ok(ref.lib.i != null, `${ref.name} card index`);
    const card = cards[ref.lib.i];

    assert.ok(card, `${ref.name} registered card`);
    assert.equal(card.signature, undefined);
  }
}

function fixtureFiles(
  extension: string,
  entry: string,
): Record<string, string> {
  return {
    "node_modules/outside/package.json":
      '{"name":"outside","types":"index.d.ts"}',
    "node_modules/outside/index.d.ts": [
      "export function external(value: number): number;",
      "export function external(value: string): string;",
      "export const callable: (value: number) => number;",
      "export const constant: number;",
      "export interface Options { enabled: boolean; }",
    ].join("\n"),
    [`entry.${extension}`]: entry,
    [`stable.${extension}`]: [
      'import * as ns from "outside";',
      "export const module = ns;",
      "export const value = ns.constant;",
    ].join("\n"),
  };
}

function workerFixture(test: TestContext, extension: string) {
  const entry = [
    'import { external, callable } from "outside";',
    "export const original = external;",
    "external(1);",
    "callable(2);",
    ...(extension === "ts"
      ? [
          'import type { Options } from "outside";',
          "export type Config = Options;",
        ]
      : []),
  ].join("\n");

  const stableFile = `stable.${extension}`;
  const entryFile = `entry.${extension}`;

  const root = createFixture(test, fixtureFiles(extension, entry));

  const snapshotsOf = () => [
    {
      name: "app",
      path: root,
      fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
    },
  ];

  return { root, entry, stableFile, entryFile, snapshotsOf };
}

for (const extension of ["js", "ts"]) {
  it(`preserves signatureless external targets through workers and seeds (${extension})`, async (test) => {
    const { root, entry, stableFile, entryFile, snapshotsOf } = workerFixture(
      test,
      extension,
    );

    const snapshots = snapshotsOf();
    const serial = buildFactsMaps(snapshots);

    const parallel = await buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, schedule: "files" },
    );

    assertEqual(parallel, serial);

    const cards = libCards(appFacts(parallel));

    assert.ok(cards.some((card) => card.signature === undefined));
    assert.ok(cards.some((card) => card.signature?.includes("value: number")));

    assertSignaturelessRefs(appFacts(parallel), stableFile);

    const seedBefore = structuredClone(parallel);
    const cardsBefore = libCards(appFacts(parallel));

    const stableBefore = structuredClone(
      fileTargets(appFacts(parallel), stableFile),
    );

    fs.writeFileSync(path.join(root, entryFile), `${entry}\nexternal("x");`);

    const changedSnapshots = snapshotsOf();

    const options = {
      seedFacts: parallel,
      resolveOnly: { app: new Set([entryFile]) },
    };

    const changedSerial = buildFactsMaps(changedSnapshots, options);

    const changedParallel = await buildFactsMapsInParallel(
      changedSnapshots,
      options,
      { jobs: 2, schedule: "files" },
    );

    assertEqual(changedParallel, changedSerial);

    assert.deepEqual(
      fileTargets(appFacts(changedParallel), stableFile),
      stableBefore,
    );

    assert.deepEqual(parallel, seedBefore);
    assert.deepEqual(libCards(appFacts(parallel)), cardsBefore);

    const changedCards = libCards(appFacts(changedParallel));

    assertSignaturelessRefs(appFacts(changedParallel), stableFile);

    assert.ok(
      changedCards.some((card) => card.signature?.includes("value: string")),
    );
  });
}
