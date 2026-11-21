import { it } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { Checker } from "../../../ts-runtime/sync.ts";
import { withFixture, withRepoFixtures } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap, buildFactsMaps } from "../../builder/build.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import {
  openIndex,
  writeRepo,
  readFactsMap,
  sqlFactsOfFile,
  readParsedFiles,
  removeUnselectedRepos,
} from "../../../../sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  it(`records origin resolution at the responsible stage and retains it in SQLite (${extension})`, () => {
    withFixture(
      {
        [`b.${extension}`]:
          "export function foo() {}\nexport function make() { return { run: () => {} }; }\n",
        [`a.${extension}`]: `import { foo, make, absent } from "./b.${extension}";
function local() {}
local();
foo();
const alias = foo;
alias();
make().run();
absent();
export function apply(callback${extension === "ts" ? ": () => void" : ""}) { callback(); }
export function missing(value${extension === "ts" ? ": any" : ""}) { value.unknown(); }`,
      },
      (root) => {
        const { fileMap, context } = buildFileGraph(
          root,
          createJavascriptPack(root),
        );

        const factsMap = buildFactsMap(fileMap, { context });
        const facts = factsMap[`a.${extension}`]!.facts;

        const expected = new Map([
          ["local", { source: "local", target: "declaration" }],
          ["foo", { source: "import", target: "declaration" }],
          ["alias", { source: "typescript", target: "declaration" }],
          ["run", { source: "typescript", target: "declaration" }],
          ["callback", { source: "local", target: "binding" }],
        ]);

        for (const [name, resolution] of expected) {
          const call = facts.find(
            (fact) => fact.role === "call" && fact.name === name,
          );

          assert.ok(call?.origin?.symbol, name);

          assert.deepEqual(
            call.originResolution,
            resolution,
            name,
          );
        }

        const unknown = facts.find(
          (fact) => fact.role === "call" && fact.name === "unknown",
        );

        assert.ok(unknown);
        assert.equal(unknown.origin, undefined);
        assert.equal(unknown.originResolution, undefined);

        const unresolved = facts.find(
          (fact) => fact.role === "call" && fact.name === "absent",
        );

        assert.deepEqual(unresolved?.origin, { file: `b.${extension}` });

        assert.deepEqual(unresolved?.originResolution, {
          source: "import",
          target: "unresolved",
        });

        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          writeRepo(
            db,
            "app",
            {
              fileMap,
              syntax: Object.fromEntries(context.parsed ?? []),
              factsMap,
              gitMap: {
                commits: {},
                blame: {},
                decl_lines: {},
                sha_points: {},
              },
              issueMap: { issues: {}, commit_issue: {} },
              chunkMap: { chunks: [] },
            },
            { root, at: "t" },
          );

          assert.deepEqual(readFactsMap(db, "app"), factsMap);

          const seed = readFactsMap(db, "app");

          const restored = buildFactsMap(fileMap, {
            context,
            extractOnly: new Set(),
            seedFacts: seed,
          });

          assert.deepEqual(restored, factsMap);

          const originalResolution = seed[`a.${extension}`]!.facts.find(
            (fact) => fact.role === "call" && fact.name === "alias",
          )!.originResolution;

          const restoredResolution = restored[`a.${extension}`]!.facts.find(
            (fact) => fact.role === "call" && fact.name === "alias",
          )!.originResolution;

          assert.notEqual(restoredResolution, originalResolution);

          const syntax = readParsedFiles(db, "app");

          assert(syntax.size > 0);

          for (const parsed of syntax.values()) {
            for (const fact of parsed.facts) {
              assert.equal(fact.origin, undefined);
              assert.equal(fact.originResolution, undefined);
            }
          }

          assert.deepEqual(
            sqlFactsOfFile({ db, repo: "app" }, `a.${extension}`),
            facts,
          );
        }

        finally {
          db.close();
        }
      },
    );
  });
}

it("records an indexed type field as a contract, not a function implementation", () => {
  withFixture(
    {
      "a.ts":
        "type C = { run: () => void };\nexport function foo(value: C) { value.run(); }",
    },
    (root) => {
      const { fileMap, context } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      const call = buildFactsMap(fileMap, { context })["a.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.ok(call?.origin?.symbol);

      assert.deepEqual(call.originResolution, {
        source: "typescript",
        target: "contract",
      });
    },
  );
});

it("distinguishes the resolved-signature fallback from a TypeScript symbol lookup", (test) => {
  test.mock.method(
    Checker.prototype,
    "getSymbolAtLocation",
    () => undefined,
  );

  test.mock.method(
    Checker.prototype,
    "getSymbolAtPosition",
    () => undefined,
  );

  withFixture(
    { "a.ts": "export function foo() { return { run() {} }; }\nfoo().run();" },
    (root) => {
      const { fileMap, context } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      const call = buildFactsMap(fileMap, { context })["a.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.ok(call?.origin?.symbol);

      assert.deepEqual(call.originResolution, {
        source: "signature",
        target: "declaration",
      });
    },
  );
});

it("records an explicit SCIP occurrence without relabelling it as a TypeScript definition", () => {
  withFixture(
    {
      "b.ts": "export function foo() {}",
      "a.ts": "const value = {};\nvalue.run();",
      "index.scip.json": JSON.stringify({
        documents: [
          {
            relative_path: "b.ts",
            occurrences: [
              { range: [0, 16, 19], symbol: "foo", symbol_roles: 1 },
            ],
          },
          {
            relative_path: "a.ts",
            occurrences: [{ range: [1, 6, 9], symbol: "foo" }],
          },
        ],
      }),
    },
    (root) => {
      const { fileMap, context } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      const call = buildFactsMap(fileMap, { context })["a.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.ok(call?.origin?.symbol);

      assert.deepEqual(call.originResolution, {
        source: "scip",
        target: "declaration",
      });
    },
  );
});

it("keeps cross-repository evidence attached to its origin and clears both when the repository is removed", () => {
  withRepoFixtures(
    {
      lib: { "index.ts": "export function foo() { return { run() {} }; }" },
      app: { "index.ts": "import { foo } from 'lib/index';\nfoo().run();" },
    },
    (directories) => {
      const index = buildRepoIndex(
        Object.entries(directories).map(([name, directory]) => ({
          name,
          path: directory,
        })),
        createJavascriptPack,
      );

      const maps = buildFactsMaps(index.snapshots);

      const call = maps.app!["index.ts"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.equal(call?.origin?.repo, "lib");

      assert.deepEqual(call?.originResolution, {
        source: "typescript",
        target: "declaration",
      });

      const db = openIndex(path.join(directories.app!, "index.sqlite"));

      try {
        for (const snapshot of index.snapshots) {
          writeRepo(
            db,
            snapshot.name,
            {
              fileMap: snapshot.fileMap,
              factsMap: maps[snapshot.name]!,
              gitMap: {
                commits: {},
                blame: {},
                decl_lines: {},
                sha_points: {},
              },
              issueMap: { issues: {}, commit_issue: {} },
              chunkMap: { chunks: [] },
            },
            { root: snapshot.path, at: "t" },
          );
        }

        assert.deepEqual(readFactsMap(db, "app"), maps.app);
        assert.deepEqual(removeUnselectedRepos(db, ["app"]), ["lib"]);

        const remaining = sqlFactsOfFile({ db, repo: "app" }, "index.ts");

        const cleared = remaining.find(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        assert.ok(cleared);
        assert.equal(cleared.origin, undefined);
        assert.equal(cleared.originResolution, undefined);
      }

      finally {
        db.close();
      }
    },
  );
});
