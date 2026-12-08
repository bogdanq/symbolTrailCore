import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { collectDelivery } from "../../context-delivery-fixture.ts";
import { graphFromMaps } from "../../load.ts";
import { withFiles } from "../card/fixture.ts";
import { mapsOf, sqlIndex } from "../card/context/sql-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`retains import sites through local and barrel export aliases (${extension})`, () => {
    const leaf = `a.${extension}`;

    return withFiles(
      {
        [leaf]: [
          "function local() {",
          "  return 1;",
          "}",
          "",
          "export function other() {",
          "  return 2;",
          "}",
          "",
          "export { local as renamed };",
          "",
        ].join("\n"),
        [`barrel.${extension}`]: `export { renamed as exposed } from "./${leaf}";\n`,
        [`star.${extension}`]: `export * from "./barrel.${extension}";\n`,
        [`unrelated-barrel.${extension}`]: `export { other as exposed } from "./${leaf}";\n`,
        [`direct.${extension}`]: [
          `import { renamed } from "./${leaf}";`,
          "",
          "renamed();",
          "",
        ].join("\n"),
        [`indirect.${extension}`]: [
          `import { exposed } from "./star.${extension}";`,
          "",
          "exposed();",
          "",
        ].join("\n"),
        [`namespace.${extension}`]: [
          `import * as values from "./${leaf}";`,
          "",
          "values.renamed();",
          "",
        ].join("\n"),
        [`unrelated.${extension}`]: [
          `import { other } from "./${leaf}";`,
          "",
          "other();",
          "",
        ].join("\n"),
        [`unrelated-use.${extension}`]: [
          `import { exposed } from "./unrelated-barrel.${extension}";`,
          "",
          "exposed();",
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
            { root, at: "aliases" },
          );

          const sql = sqlIndex(db, root);
          graph.meta.version = sql.meta.version;

          const args = {
            queries: [{ file: leaf, symbol: "local", direction: "incoming" }],
          };

          const text = await collectDelivery(
            graph,
            "context",
            args,
          );

          assert.equal(
            text,
            await collectDelivery(
              sql,
              "context",
              args,
            ),
          );

          for (const [file, name] of [
            ["direct", "renamed"],
            ["indirect", "exposed"],
            ["namespace", "renamed"],
          ]) {
            assert.match(
              text,
              new RegExp(
                file +
                  "\\." +
                  extension +
                  "\\n +1(?::\\d+)? import " +
                  name +
                  "\\b",
                "m",
              ),
            );
          }

          assert.doesNotMatch(text, new RegExp(`unrelated\\.${extension}`));

          assert.doesNotMatch(
            text,
            new RegExp(`unrelated-(?:barrel|use)\\.${extension}`),
          );
        }

        finally {
          db.close();
        }
      },
    );
  });
}
