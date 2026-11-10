import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { ambientFixture } from "./resolve-ambient-isolation-fixture.ts";
import { initialWorkerBarrier } from "./resolve-barrier.ts";
import { PARALLEL, assertCatalogsEqual } from "./resolve-fixture.ts";

export async function ambientIsolation(test: TestContext, extension: string) {
  const histories = initialWorkerBarrier(test);

  const snapshots = ambientFixture(test, extension);

  const original = structuredClone(snapshots);
  const serial = buildFactsMaps(snapshots);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    PARALLEL,
  );

  assertCatalogsEqual(parallel, serial);
  assert.deepEqual(snapshots, original);
  assert.equal(histories.length, 2);

  assert.ok(
    histories.some(
      (history) =>
        history.length >= 2 &&
        history[0]?.startsWith("left") &&
        history.includes("right"),
    ),
    "right must follow a left root in the same semantic process",
  );

  for (const name of ["left1", "left2", "right"]) {
    const side = name === "right" ? "right" : "left";
    const factsMap = parallel[name]!;
    const facts = factsMap[`entry.${extension}`]!.facts;

    const declaration = factsMap[`maker.${extension}`]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === "run",
    );

    assert.ok(declaration);

    assert.deepEqual(
      facts.find((fact) => fact.role === "call" && fact.name === "run")?.origin,
      { file: `maker.${extension}`, symbol: declaration.symbol },
    );

    const call = facts.find(
      (fact) => fact.role === "call" && fact.name === side,
    );

    assert.ok(call?.lib);

    assert.deepEqual(libCards(factsMap)[call.lib.i!], {
      pkg: "@types/custom",
      name: side,
      signature: `${side}(): void`,
      symbol: `index.d.ts/make().anonymous95:${side}().`,
    });

    assert.ok(
      libCards(factsMap).some(
        (card) =>
          card.name === "make" &&
          card.signature === `declare function make(): { ${side}(): void }`,
      ),
    );
  }
}
