import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import {
  PARALLEL,
  assertCatalogsEqual,
  fixtureRepos,
} from "./resolve-fixture.ts";

export async function scriptGlobals(test: TestContext, extension: string) {
  const directories = fixtureRepos(
    test,
    Object.fromEntries(
      ["left", "right"].map((name) => [
        name,
        {
          [`maker.${extension}`]: `function make() {
  return new class { ${name}() {} };
}`,
          [`entry.${extension}`]: `export const result = make().${name}();`,
        },
      ]),
    ),
  );

  const snapshots = Object.entries(directories).map(([name, root]) => ({
    name,
    path: root,
    fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
  }));

  const original = structuredClone(snapshots);
  const serial = buildFactsMaps(snapshots);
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

  assertCatalogsEqual(parallel, serial);
  assert.deepEqual(snapshots, original);

  for (const name of ["left", "right"]) {
    assert.deepEqual(phases.get(name), ["start", "end"]);

    const factsMap = parallel[name]!;

    const declaration = factsMap[`maker.${extension}`]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === name,
    );

    const call = factsMap[`entry.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === name,
    );

    assert.ok(declaration);

    assert.deepEqual(call?.origin, {
      file: `maker.${extension}`,
      symbol: declaration.symbol,
    });
  }
}
