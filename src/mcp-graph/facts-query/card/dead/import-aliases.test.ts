import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps } from "../../../load.ts";
import { mapsOf, sqlIndex } from "../callers/sql-fixture.ts";
import { withFiles } from "../fixture.ts";

for (const extension of ["js", "ts"]) {
  for (const kind of ["named", "namespace", "default"]) {
    it(`keeps an import-only declaration live in maps and SQLite (${extension}, ${kind})`, () => {
      const leaf = `a.${extension}`;

      return withFiles(
        {
          [leaf]: [
            "export function target() {",
            "  return 1;",
            "}",
            "",
            "function unused() {",
            "  return 2;",
            "}",
            "",
            "export function renamed() {",
            "  return 3;",
            "}",
            "",
          ].join("\n"),
          [`barrel.${extension}`]: `export { target as ${kind === "default" ? "default" : "renamed"} } from "./${leaf}";\n`,
          [`use.${extension}`]:
            kind === "namespace"
              ? `import * as values from "./barrel.${extension}";\n`
              : kind === "default"
                ? `import picked from "./barrel.${extension}";\n`
                : `import { renamed } from "./barrel.${extension}";\n`,
        },
        async (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

          const graph = graphFromMaps(
            fileMap,
            buildFactsMap(fileMap),
            { root },
          );

          const db = openIndex(":memory:");

          try {
            writeRepo(
              db,
              "app",
              mapsOf(graph),
              { root, at: "dead-alias" },
            );

            const sql = sqlIndex(db, root);

            for (const selectors of [
              { file: leaf },
              { file: leaf, symbol: "target" },
            ]) {
              const args = { queries: [selectors] };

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

              if (selectors.symbol) {
                assert.match(stored, /^target.*live/m);
                assert.match(stored, /prod 1 · test 0/);

                assert.match(
                  stored,
                  kind === "default" ? /import default/ : /import renamed/,
                );
              }

              else {
                assert.match(stored, /^dead .*  2$/m);
                assert.match(stored, /unused/);
                assert.match(stored, /renamed/);
                assert.doesNotMatch(stored, /\btarget\b/);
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
