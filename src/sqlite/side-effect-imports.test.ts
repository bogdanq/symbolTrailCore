/** Импорты ради выполнения сохраняются отдельно от использования экспортов. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../code-index/file-graph";
import { buildRepoIndex } from "../code-index/file-graph/repo";
import { buildFactsMap } from "../code-index/fact-graph";
import { createJavascriptPack } from "../code-index/lang";
import { withFixture, withRepoFixtures } from "../test/pipeline";
import {
  openIndex,
  outEdgesChanged,
  readFileSkeleton,
  readOutgoingEdges,
  readPublication,
  readRepo,
  sqlEdgesBySpecifierName,
  sqlUnusedDecls,
  writeRepo,
  type RepoMaps,
} from "./store";

function maps(fileMap: RepoMaps["fileMap"]): RepoMaps {
  return {
    fileMap,
    factsMap: buildFactsMap(fileMap, { deferTypes: true }),
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

for (const extension of ["js", "ts"]) {
  for (const mode of ["full", "selective"]) {
    it(`${mode} write preserves side-effect and namespace imports separately (${extension})`, () => {
      withFixture(
        {
          [`app.${extension}`]: [
            `import "./setup.${extension}";`,
            `import * as setup from "./setup.${extension}";`,
          ].join("\n"),
          [`setup.${extension}`]: "export function boot() {}",
          [`only-side-effect.${extension}`]: `import "./unused.${extension}";`,
          [`unused.${extension}`]: "export function unused() {}",
        },
        (root) => {
          const db = openIndex(path.join(root, "index.sqlite"));

          try {
            const { fileMap } = buildFileGraph(
              root,
              createJavascriptPack(root),
            );

            const input = maps(fileMap);
            const app = `app.${extension}`;
            const setup = `setup.${extension}`;
            const sideEffect = `only-side-effect.${extension}`;
            const unused = `unused.${extension}`;

            if (mode === "selective") {
              const before = structuredClone(input);

              for (const node of Object.values(before.fileMap)) node.out = [];

              writeRepo(
                db,
                "app",
                before,
                { root, at: "before" },
              );
            }

            const publication = readPublication(db);

            writeRepo(
              db,
              "app",
              input,
              { root, at: "after" },
              mode === "selective"
                ? {
                    files: [],
                    edges: [app, sideEffect],
                    exports: [],
                    blame: [],
                  }
                : undefined,
            );

            assert.notEqual(readPublication(db), publication);
            assert.equal(fileMap[app]!.out.length, 2);
            assert.equal(fileMap[app]!.out[0]!.sideEffect, true);
            assert.equal(fileMap[app]!.out[1]!.sideEffect, undefined);

            for (const stored of [
              readRepo(db, "app")!.fileMap,
              readFileSkeleton(db, "app"),
            ]) {
              assert.deepEqual(stored[app]!.out, fileMap[app]!.out);
              assert.deepEqual(stored[setup]!.in, fileMap[setup]!.in);
              assert.deepEqual(stored[unused]!.in, fileMap[unused]!.in);
            }

            assert.deepEqual(
              readOutgoingEdges(db, "app")[app],
              fileMap[app]!.out,
            );

            assert.deepEqual(
              sqlEdgesBySpecifierName(db, "*").map((edge) => ({
                file: edge.fromFile,
                line: edge.line,
              })),
              [{ file: app, line: 2 }],
            );

            const unusedDeclarations = sqlUnusedDecls(
              db,
              "app",
              [unused],
              false,
            );

            assert.deepEqual(
              unusedDeclarations.hits.map((hit) => hit.name),
              ["unused"],
            );

            assert.equal(
              sqlUnusedDecls(
                db,
                "app",
                [setup],
                false,
              ).hits.length,
              0,
            );

            assert.equal(
              outEdgesChanged(
                [fileMap[app]!.out[0]!],
                [{ ...fileMap[app]!.out[0]!, sideEffect: undefined }],
              ),
              true,
            );
          }

          finally {
            db.close();
          }
        },
      );
    });
  }

  it(`round-trips multiline and same-line import ranges (${extension})`, () => {
    withFixture(
      {
        [`app.${extension}`]: [
          "import",
          `  "./setup.${extension}";`,
          `import "./setup.${extension}"; import "./setup.${extension}"; export const value = 1;`,
        ].join("\n"),
        [`setup.${extension}`]: "",
      },
      (root) => {
        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const app = `app.${extension}`;
          const setup = `setup.${extension}`;
          const statementWidth = `import "./setup.${extension}";`.length;

          assert.deepEqual(
            fileMap[app]!.out.map((edge) => edge.importRange),
            [
              {
                line: 1,
                column: 1,
                endLine: 2,
                endColumn: `  "./setup.${extension}";`.length + 1,
              },
              {
                line: 3,
                column: 1,
                endLine: 3,
                endColumn: statementWidth + 1,
              },
              {
                line: 3,
                column: statementWidth + 2,
                endLine: 3,
                endColumn: statementWidth * 2 + 2,
              },
            ],
          );

          writeRepo(
            db,
            "app",
            maps(fileMap),
            { root, at: "after" },
          );

          for (const stored of [
            readRepo(db, "app")!.fileMap,
            readFileSkeleton(db, "app"),
          ]) {
            assert.deepEqual(stored[app]!.out, fileMap[app]!.out);
            assert.deepEqual(stored[setup]!.in, fileMap[setup]!.in);
          }

          assert.deepEqual(
            readOutgoingEdges(db, "app")[app],
            fileMap[app]!.out,
          );

          const first = fileMap[app]!.out[0]!;

          assert.equal(
            outEdgesChanged(
              [first],
              [
                {
                  ...first,
                  importRange: { ...first.importRange!, column: 2 },
                },
              ],
            ),
            true,
          );
        }

        finally {
          db.close();
        }
      },
    );
  });

  it(`preserves side-effect incoming edges from another repository (${extension})`, () => {
    withRepoFixtures(
      {
        lib: { [`setup.${extension}`]: "export function boot() {}" },
        app: {
          [`app.${extension}`]: [
            `import "lib/setup.${extension}";`,
            `import * as setup from "lib/setup.${extension}";`,
            `import "lib/setup.${extension}";`,
          ].join("\n"),
        },
      },
      (directories) => {
        const index = buildRepoIndex(
          [
            { name: "lib", path: directories.lib! },
            { name: "app", path: directories.app! },
          ],
          createJavascriptPack,
        );

        const db = openIndex(path.join(directories.app!, "index.sqlite"));

        try {
          for (const snapshot of index.snapshots) {
            writeRepo(
              db,
              snapshot.name,
              maps(snapshot.fileMap),
              { root: snapshot.path, at: "after" },
            );
          }

          const target = `setup.${extension}`;
          const source = `app.${extension}`;

          const lib = index.snapshots.find(
            (snapshot) => snapshot.name === "lib",
          )!;

          const app = index.snapshots.find(
            (snapshot) => snapshot.name === "app",
          )!;

          assert.equal(app.fileMap[source]!.out.length, 3);
          assert.equal(app.fileMap[source]!.out[2]!.sideEffect, true);

          for (const stored of [
            readRepo(db, "lib")!.fileMap,
            readFileSkeleton(db, "lib"),
          ]) {
            assert.deepEqual(stored[target]!.in, lib.fileMap[target]!.in);
            assert.equal(stored[target]!.in[0]!.repo, "app");
            assert.equal(stored[target]!.in[0]!.sideEffect, true);
          }

          assert.deepEqual(
            readOutgoingEdges(db, "app")[source],
            app.fileMap[source]!.out,
          );

          assert.deepEqual(sqlEdgesBySpecifierName(db, "*"), [
            {
              fromFile: source,
              toFile: target,
              importerRepo: "app",
              toRepo: "lib",
              line: 2,
            },
          ]);
        }

        finally {
          db.close();
        }
      },
    );
  });
}
