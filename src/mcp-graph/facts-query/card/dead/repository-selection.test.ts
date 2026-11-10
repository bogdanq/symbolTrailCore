import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { mapsOf, sqlIndex } from "../callers/sql-fixture.ts";
import { decl, project } from "../fixture.ts";

it("rejects an unknown repository before selecting a dead catalog", async () => {
  const graph = project({
    "a.js": [
      decl(
        "a.js",
        "candidate",
        1,
      ),
    ],
  });

  graph.repo = "app";
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      mapsOf(graph),
      { root: graph.meta.root, at: "dead-repository" },
    );

    for (const source of [graph, sqlIndex(db, graph.meta.root)]) {
      for (const selectors of [
        {},
        { file: "a.js" },
        { file: "a.js", symbol: "candidate" },
      ]) {
        const text = await runCardTool(
          source,
          "dead",
          { queries: [{ ...selectors, repo: "missing" }] },
        );

        assert.equal(text, "Репо не найден: missing");
      }

      const valid = await runCardTool(
        source,
        "dead",
        { queries: [{ file: "a.js", repo: "app" }] },
      );

      assert.match(valid, /candidate/);
    }
  }

  finally {
    db.close();
  }
});
