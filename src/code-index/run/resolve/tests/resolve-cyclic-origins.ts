import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { cyclicFixture } from "./resolve-cyclic-origins-fixture.ts";
import { PARALLEL, assertCatalogsEqual } from "./resolve-fixture.ts";

export async function cyclicOrigins(test: TestContext, extension: string) {
  const snapshots = cyclicFixture(test, extension);

  const original = structuredClone(snapshots);
  const serial = buildFactsMaps(snapshots);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    PARALLEL,
  );

  assertCatalogsEqual(parallel, serial);
  assert.deepEqual(snapshots, original);

  const app = parallel.app![`index.${extension}`]!.facts;

  for (const [repo, name] of [
    ["left", "exact"],
    ["right", "foreign"],
  ] as const) {
    const declaration = parallel[repo]![`index.${extension}`]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === name,
    );

    assert.ok(declaration);

    assert.deepEqual(
      app.find((fact) => fact.role === "call" && fact.name === name)?.origin,
      { repo, file: `index.${extension}`, symbol: declaration.symbol },
    );
  }

  const base = parallel.left![`index.${extension}`]!.facts.find(
    (fact) => fact.role === "decl" && fact.name === "work",
  );

  const child = app.find(
    (fact) => fact.role === "decl" && fact.name === "work",
  );

  assert.ok(base);
  assert.equal(child?.overrides, base.symbol);

  assert.equal(
    app.find((fact) => fact.role === "call" && fact.name === "missing")?.origin,
    undefined,
  );

  const cards = libCards(parallel.app!);

  assert.equal(cards.length, 3);

  assert.deepEqual(
    cards.filter((card) => card.signature == null),
    [
      {
        pkg: "outside",
        name: "external",
        symbol: "index.d.ts/external().",
      },
    ],
  );

  const overloads = cards.filter((card) => card.signature != null);

  assert.equal(overloads.length, 2);
  assert.match(overloads[0]!.signature!, /value: number/);
  assert.match(overloads[1]!.signature!, /value: string/);
}
