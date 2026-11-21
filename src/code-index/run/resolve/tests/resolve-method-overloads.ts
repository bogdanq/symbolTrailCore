import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import {
  PARALLEL,
  assertCatalogsEqual,
  fixtureRepos,
} from "./resolve-fixture.ts";

export async function methodOverloads(test: TestContext) {
  const directories = fixtureRepos(test, {
    lib: {
      "package.json": '{"name":"@x/lib"}',
      "index.ts": `export interface Worker {
  work(value: number): number;
  work(value: string): string;
}
export type Other = {
  work(value: number): number,
  work(value: string): string,
};
export interface Child extends Worker {}`,
    },
    app: {
      "index.ts": `import type { Worker, Other, Child } from "@x/lib";
export function run(worker: Worker, other: Other, child: Child) {
  worker.work(1); worker.work("x");
  other.work(1); other.work("x");
  child.work("x");
}`,
    },
  });

  const { snapshots } = buildRepoIndex(
    Object.entries(directories).map(([name, root]) => ({ name, path: root })),
    createJavascriptPack,
  );

  const serial = buildFactsMaps(snapshots);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    PARALLEL,
  );

  assertCatalogsEqual(parallel, serial);

  const declarations = parallel.lib!["index.ts"]!.facts.filter(
    (fact) => fact.role === "decl" && fact.declKind === "method",
  );

  const calls = parallel.app!["index.ts"]!.facts.filter(
    (fact) => fact.role === "call" && fact.name === "work",
  );

  assert.equal(declarations.length, 4);
  assert.equal(new Set(declarations.map((fact) => fact.symbol)).size, 4);
  assert.equal(calls.length, 5);

  for (const [index, declaration] of [
    declarations[0],
    declarations[1],
    declarations[2],
    declarations[3],
    declarations[1],
  ].entries()) {
    const call = calls[index]!;

    assert.deepEqual(call.origin, {
      repo: "lib",
      file: "index.ts",
      symbol: declaration!.symbol,
    });

    assert.equal(call.originResolution?.target, "contract");
  }
}
