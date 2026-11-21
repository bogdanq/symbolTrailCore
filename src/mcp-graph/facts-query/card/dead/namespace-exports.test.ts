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

            const args = { queries: [{ src: leaf }] };

            const memory = await runCardTool(
              graph,
              "dead",
              args,
            );

            const stored = await runCardTool(
              sql,
              "dead",
              args,
            );

            assert.equal(stored, memory);
            assert.match(memory, /^dead .* 2$/m);
            assert.match(memory, /kinds file=0 export=1 import=0 decl=1/);
            assert.match(memory, /chosen/);
            assert.doesNotMatch(memory, /\bother\b/);
          }

          finally {
            db.close();
          }
        },
      );
    });
  }
}
