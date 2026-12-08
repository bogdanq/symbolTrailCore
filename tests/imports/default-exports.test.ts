import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../src/code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import { runCardTool } from "../../src/mcp-graph/dispatch.ts";
import { graphFromMaps } from "../../src/mcp-graph/load.ts";
import {
  mapsOf,
  sqlIndex,
} from "../../src/mcp-graph/facts-query/card/context/sql-fixture.ts";
import { openIndex, writeRepo } from "../../src/sqlite/store.ts";
import { withFiles } from "../../src/mcp-graph/facts-query/card/fixture.ts";

for (const extension of ["js", "ts"]) {
  for (const [kind, declaration] of [
    ["function", "export default function chosen() {\n  return 1;\n}\n"],
    ["class", "export default class Chosen {\n  value = 1;\n}\n"],
    ["generator", "export default function* chosen() {\n  yield 1;\n}\n"],
  ]) {
    it(`keeps named default ${kind} out of named and star exports (${extension})`, () =>
      withFiles(
        {
          [`a.${extension}`]: `${declaration}\nexport const other = 2;\n`,
          [`barrel.${extension}`]: `export * from "./a.${extension}";\n`,
          [`twice.${extension}`]: `export * from "./barrel.${extension}";\n`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const local = fileMap[`a.${extension}`]!.exports;

          assert.deepEqual(Object.keys(local).sort(), ["default", "other"]);

          for (const file of [`barrel.${extension}`, `twice.${extension}`]) {
            assert.deepEqual(Object.keys(fileMap[file]!.exports), ["other"]);
            assert.deepEqual(fileMap[file]!.exports.other, local.other);
          }
        },
      ));
  }

  it(`preserves explicit exports of a default declaration and an explicit barrel default (${extension})`, () =>
    withFiles(
      {
        [`a.${extension}`]: [
          "export default function chosen() {",
          "  return 1;",
          "}",
          "",
          "export { chosen, chosen as renamed };",
          "",
        ].join("\n"),
        [`barrel.${extension}`]: [
          `export * from "./a.${extension}";`,
          "",
          "export default function own() {",
          "  return 2;",
          "}",
          "",
        ].join("\n"),
        [`alias.${extension}`]: `export { default, default as selected } from "./a.${extension}";\n`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const leaf = fileMap[`a.${extension}`]!.exports;
        const barrel = fileMap[`barrel.${extension}`]!.exports;
        const alias = fileMap[`alias.${extension}`]!.exports;

        assert.deepEqual(Object.keys(leaf).sort(), [
          "chosen",
          "default",
          "renamed",
        ]);

        assert.deepEqual(leaf.chosen, leaf.default);
        assert.deepEqual(leaf.renamed, leaf.default);

        assert.deepEqual(Object.keys(barrel).sort(), [
          "chosen",
          "default",
          "renamed",
        ]);

        assert.equal(barrel.default!.file, `barrel.${extension}`);
        assert.deepEqual(alias.default, leaf.default);
        assert.deepEqual(alias.selected, leaf.default);
      },
    ));

  it(`keeps a default declaration dead through namespace import of a star barrel (${extension})`, () =>
    withFiles(
      {
        [`a.${extension}`]: [
          "export default function chosen() {",
          "  return 1;",
          "}",
          "",
          "export const other = 2;",
          "",
        ].join("\n"),
        [`barrel.${extension}`]: `export * from "./a.${extension}";\n`,
        [`use.${extension}`]: [
          `import * as ns from "./barrel.${extension}";`,
          "void ns.other;",
          "",
        ].join("\n"),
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
            { root, at: "default-exports" },
          );

          const sql = sqlIndex(db, root);
          graph.meta.version = sql.meta.version;
          const args = { queries: [{ src: `a.${extension}` }] };

          const text = await runCardTool(
            graph,
            "dead",
            args,
          );

          assert.match(text, /chosen/);
          assert.doesNotMatch(text, /\bother\b/);

          assert.equal(
            await runCardTool(
              sql,
              "dead",
              args,
            ),
            text,
          );
        }

        finally {
          db.close();
        }
      },
    ));
}
