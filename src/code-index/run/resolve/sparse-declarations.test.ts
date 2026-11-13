import { it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { prepareFactsMaps } from "../../fact-graph/builder/prepare.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { openIndex, readFactsMap, writeRepo } from "../../../sqlite/store.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";
import { assertCatalogsEqual, fixtureRepos } from "./tests/resolve-fixture.ts";

const executions = [
  { name: "inline", jobs: 1, executor: "threads" },
  { name: "threads", jobs: 2, executor: "threads" },
  { name: "processes", jobs: 2, executor: "processes" },
] as const;

for (const extension of ["js", "ts"]) {
  for (const execution of executions) {
    it(`resolves sparse SQLite seeds with a factless file (${extension}, ${execution.name})`, async (test) => {
      const entry = `entry.${extension}`;
      const empty = `empty.${extension}`;
      const stable = `stable.${extension}`;

      const files = {
        [entry]: `import "./${empty}";\nimport { stable } from "./${stable}";\nstable();`,
        [empty]: "// Файл без фактов.\n",
        [stable]: "export function stable() { return 1; }",
      };

      const directories = fixtureRepos(test, { first: files, second: files });

      const roots = Object.entries(directories).map(([name, root]) => ({
        name,
        path: root,
      }));

      const { snapshots } = buildRepoIndex(roots, createJavascriptPack);
      const { catalog } = prepareFactsMaps(snapshots);
      const seedFacts: Record<string, FactsMap> = {};

      for (const snapshot of snapshots) {
        const db = openIndex(path.join(snapshot.path, "index.sqlite"));

        try {
          writeRepo(
            db,
            snapshot.name,
            {
              fileMap: snapshot.fileMap,
              factsMap: catalog[snapshot.name]!,
              gitMap: {
                commits: {},
                blame: {},
                decl_lines: {},
                sha_points: {},
              },
              issueMap: { issues: {}, commit_issue: {} },
              chunkMap: { chunks: [] },
            },
            { root: snapshot.path, at: "test", configuration: {} },
          );

          seedFacts[snapshot.name] = readFactsMap(
            db,
            snapshot.name,
            {
              skipFiles: [entry],
            },
          );
        }

        finally {
          db.close();
        }

        assert.ok(snapshot.fileMap[empty]);
        assert.deepEqual(catalog[snapshot.name]![empty]!.facts, []);
        assert.equal(seedFacts[snapshot.name]![empty], undefined);
        assert.ok(seedFacts[snapshot.name]![stable]);
      }

      const original = structuredClone(snapshots);
      const seedBefore = structuredClone(seedFacts);

      const options = {
        seedFacts,
        resolveOnly: Object.fromEntries(
          snapshots.map((snapshot) => [snapshot.name, new Set([entry])]),
        ),
      };

      const expected = buildFactsMaps(snapshots, options);

      const actual = await buildFactsMapsInParallel(
        snapshots,
        options,
        execution,
      );

      assertCatalogsEqual(actual, expected);
      assert.deepEqual(snapshots, original);
      assert.deepEqual(seedFacts, seedBefore);

      for (const snapshot of snapshots) {
        const facts = actual[snapshot.name]!;

        const declaration = facts[stable]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "stable",
        );

        const call = facts[entry]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "stable",
        );

        assert.ok(declaration);
        assert.ok(call);
        assert.equal(call.origin?.file, stable);
        assert.equal(call.origin?.symbol, declaration.symbol);
      }
    });
  }
}
