import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps } from "../../../load.ts";
import { withFiles } from "../fixture.ts";
import { mapsOf, sqlIndex } from "../callers/sql-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps the exact parent after a nested namesake method (${extension})`, () => {
    const file = `a.${extension}`;

    const code = [
      "class Outer {",
      "  run() {",
      "    class Inner {",
      "      run() {",
      "        innerLeaf();",
      "      }",
      "    }",
      "",
      "    leaf();",
      "  }",
      "}",
      "",
    ].join("\n");

    return withFiles({ [file]: code }, async (root) => {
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
          { root, at: "parent-address" },
        );

        const sql = sqlIndex(db, root);
        graph.meta.version = sql.meta.version;

        for (const [name, parent] of [
          ["leaf", "run:2:3-10"],
          ["innerLeaf", "run:4:7-6"],
        ]) {
          const args = { queries: [{ name }] };

          const text = await runCardTool(
            graph,
            "find",
            args,
          );

          assert.equal(
            text,
            await runCardTool(
              sql,
              "find",
              args,
            ),
          );

          assert.ok(text.includes(parent), text);
        }
      }

      finally {
        db.close();
      }
    });
  });
}
