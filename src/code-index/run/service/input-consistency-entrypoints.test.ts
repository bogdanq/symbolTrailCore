import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import { resolvedImportsOf } from "../../file-graph/import-targets.ts";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMapsInParallel } from "../resolve/resolve.ts";
import { withSourceProvider } from "../resolve/source-provider.ts";
import { createIndexExecution } from "./execution.ts";
import {
  BUDGET,
  publicEntryFixture,
  workerPackageFixture,
} from "./input-consistency-fixture.ts";
import { SourceRegistry } from "./sources.ts";

for (const kind of ["package", "federation"]) {
  it(`keeps ${kind} public entrypoints pinned across A-B-A`, async (test) => {
    const { config, source, configuration, original, request } =
      publicEntryFixture(test, kind);

    const execute = createIndexExecution(
      new SourceRegistry(),
      BUDGET,
      async (roots, _world, options) => {
        const index = buildRepoIndex(
          roots,
          createJavascriptPack,
          (done, total) => {
            if (done === total && done > 0)
              fs.writeFileSync(config, configuration("b"));
          },
        );

        const snapshot = index.snapshots.find((item) => item.name === "app")!;

        assert.deepEqual(
          resolvedImportsOf(snapshot.context!, "app.ts")?.get(source),
          { to: "a.ts", repo: "provider" },
        );

        fs.writeFileSync(config, original);
        await options?.beforePublish?.();
      },
    );

    await execute(
      request,
      new AbortController().signal,
      () => {},
    );
  });
}

it("keeps worker package exports pinned when disk changes to B and returns to A", async (test) => {
  const { packageFile, packageJson, snapshots, shared } =
    workerPackageFixture(test);

  fs.writeFileSync(packageFile, packageJson("b"));

  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "2";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;
  });

  const facts = await withSourceProvider(
    async () => shared,
    () =>
      buildFactsMapsInParallel(
        snapshots,
        undefined,
        { jobs: 2, executor: "threads" },
      ),
  );

  fs.writeFileSync(packageFile, packageJson("a"));

  const call = facts.app!["app.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(call?.origin?.repo, "provider");
  assert.equal(call?.origin?.file, "a.ts");
});
