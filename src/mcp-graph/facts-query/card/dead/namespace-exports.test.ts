import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { mapsOf, sqlIndex } from "../callers/sql-fixture.ts";
import { project, withFiles } from "../fixture.ts";

for (const extension of ["js", "ts"]) {
  for (const other of [false, true]) {
    it(`keeps a default declaration dead behind export star (${extension}, named export ${other})`, () => {
      const leaf = `a.${extension}`;
      const barrel = `barrel.${extension}`;
      const use = `use.${extension}`;

      const code = [
        "export default function chosen() {",
        "  return 1;",
        "}",
        "",
        ...(other ? ["export const other = 2;", ""] : []),
      ].join("\n");

      return withFiles(
        {
          [leaf]: code,
          [barrel]: `export * from "./${leaf}";\n`,
          [use]: `import * as ns from "./${barrel}";\n`,
        },
        async (root, absolute) => {
          const facts = extractFacts(code, leaf).facts;

          const chosen = facts.find(
            (fact) => fact.role === "decl" && fact.name === "chosen",
          )!;

          const named = facts.find(
            (fact) => fact.role === "decl" && fact.name === "other",
          );

          const graph = project(
            {
              [leaf]: {
                facts,
                absPath: absolute[leaf],
                in: [{ from: barrel, kind: "reexport", specifiers: ["*"] }],
              },
              [barrel]: {
                facts: [],
                absPath: absolute[barrel],
                out: [{ to: leaf, kind: "reexport", specifiers: ["*"] }],
                in: [{ from: use, kind: "import", specifiers: ["*"] }],
              },
              [use]: {
                facts: [],
                absPath: absolute[use],
                out: [{ to: barrel, kind: "import", specifiers: ["*"] }],
              },
            },
            root,
          );

          graph.fileMap[leaf]!.exports.default = {
            file: leaf,
            line: chosen.line,
            offset: chosen.span_start,
          };

          if (named) {
            const site = {
              file: leaf,
              line: named.line,
              offset: named.span_start,
            };

            graph.fileMap[leaf]!.exports.other = site;
            graph.fileMap[barrel]!.exports.other = site;
          }

          const db = openIndex(":memory:");

          try {
            writeRepo(
              db,
              "app",
              mapsOf(graph),
              { root, at: "namespace-exports" },
            );

            const sql = sqlIndex(db, root);

            for (const selectors of [
              { file: leaf },
              { file: leaf, symbol: "chosen" },
            ]) {
              const args = { queries: [selectors] };

              const memory = await runCardTool(
                graph,
                "dead",
                args,
              );

              assert.equal(
                await runCardTool(
                  sql,
                  "dead",
                  args,
                ),
                memory,
              );

              if (selectors.symbol) {
                assert.match(memory, /^chosen.*dead/m);
                assert.match(memory, /prod 0 · test 0/);
              }

              else {
                assert.match(memory, /^dead .*  1$/m);
                assert.match(memory, /chosen/);
                assert.doesNotMatch(memory, /\bother\b/);
              }
            }
          }

          finally {
            db.close();
          }
        },
      );
    });
  }
}
