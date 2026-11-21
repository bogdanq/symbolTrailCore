import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../../fact-graph/model/types.ts";
import { snapshotName } from "../../../file-graph/repo/repo-index.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { PARALLEL } from "./resolve-fixture.ts";
import { prototypeFixture } from "./resolve-prototype-origins-fixture.ts";

export async function prototypeOrigins(test: TestContext, extension: string) {
  const { directories, snapshots } = prototypeFixture(test, extension);

  assert.equal(
    snapshotName({ name: "__proto__", path: directories.provider! }),
    "__proto__",
  );

  const original = structuredClone(snapshots);
  const serial = buildFactsMaps(snapshots);

  const declaration = serial.__proto__![`index.${extension}`]!.facts.find(
    (fact) => fact.role === "decl" && fact.name === "run",
  );

  assert.ok(declaration);

  const expected = {
    file: `index.${extension}`,
    symbol: declaration.symbol,
    repo: "__proto__",
  };

  assert.deepEqual(
    serial.consumer![`entry.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "run",
    )?.origin,
    expected,
  );

  const phases = new Map<string, ("start" | "end")[]>();

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    {
      onTypes: (name, phase) => {
        const events = phases.get(name) ?? [];

        events.push(phase);
        phases.set(name, events);
      },
    },
    PARALLEL,
  );

  const normalize = (catalog: Record<string, FactsMap>) =>
    new Map(
      snapshots.map(({ name }) => [
        name,
        { factsMap: catalog[name], libs: libCards(catalog[name]!) },
      ]),
    );

  assert.deepEqual(normalize(parallel), normalize(serial));
  assert.deepEqual(snapshots, original);
  assert.deepEqual(phases.get("__proto__"), ["start", "end"]);
  assert.deepEqual(phases.get("consumer"), ["start", "end"]);

  assert.deepEqual(
    parallel.consumer![`entry.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "run",
    )?.origin,
    expected,
  );
}
