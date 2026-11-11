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
  it(`keeps exact parent ranges for single and grouped namesake methods (${extension})`, () => {
    const file = `a.${extension}`;

    const code = [
      "class Outer {",
      "  run() {",
      "    class Inner {",
      "      run() {",
      "        innerLeaf();",
      "        sharedLeaf();",
      "        sharedLeaf();",
      "      }",
      "    }",
      "",
      "    leaf();",
      "    sharedLeaf();",
      "    sharedLeaf();",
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
          ["leaf", "run:2:3-14"],
          ["innerLeaf", "run:4:7-8"],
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

        const args = { queries: [{ name: "sharedLeaf" }] };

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

        assert.match(text, /selection · total 4 .* shown 4 .* complete/);
        assert.match(text, /run:4:7-8\n\s+6:9 7:9/);
        assert.match(text, /run:2:3-14\n\s+12:5 13:5/);
        assert.equal(text.includes("source "), false);
      }

      finally {
        db.close();
      }
    });
  });
}
