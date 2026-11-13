import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { runCardTool } from "../../dispatch.ts";
import {
  mapsOf,
  sqlIndex,
} from "../../facts-query/card/callers/sql-fixture.ts";
import { file } from "../../facts-query/fixtures.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";

it("rejects an unknown cycle repository without selecting another snapshot", async () => {
  const graphs = ["app", "lib"].map((repo) =>
    graphFromMaps(
      {
        "a.js": file("a.js", {
          out: [{ to: "a.js", kind: "import", specifiers: [], line: 1 }],
        }),
      },
      {},
      { root: `/fixture/${repo}` },
      { repo },
    ),
  );

  const index = indexFromMaps(graphs, { root: "/fixture" });
  const db = openIndex(":memory:");

  try {
    for (const graph of graphs) {
      writeRepo(
        db,
        graph.repo!,
        mapsOf(graph),
        { root: graph.meta.root, at: "cycle-repository" },
      );
    }

    const sources = [
      graphs[0],
      index,
      indexFromMaps([...graphs].reverse(), index.meta),
      sqlIndex(
        db,
        "/fixture",
        ["app"],
      ),
      sqlIndex(
        db,
        "/fixture",
        ["app", "lib"],
      ),
    ];

    for (const source of sources) {
      for (const file of [undefined, "a.js", "missing.js"]) {
        const text = await runCardTool(
          source,
          "cycles",
          { queries: [{ repo: "missing", file }] },
        );

        assert.equal(text, "Репо не найден: missing");
      }

      for (const file of [undefined, "a.js"]) {
        const text = await runCardTool(
          source,
          "cycles",
          { queries: [{ repo: "app", file }] },
        );

        assert.match(text, /^cycles 1\n(?:repo app\n)? a\.js:1 → a\.js$/);
        assert.doesNotMatch(text, /lib/);
      }

      assert.equal(
        await runCardTool(
          source,
          "cycles",
          { queries: [{ repo: "app", file: "missing.js" }] },
        ),
        "Файл не найден: missing.js",
      );
    }
  }

  finally {
    db.close();
  }
});

it("handles an empty cycle index without selecting a missing graph", async () => {
  const index = indexFromMaps([], { root: "/fixture" });

  for (const file of [undefined, "a.js"]) {
    assert.equal(
      await runCardTool(
        index,
        "cycles",
        { queries: [{ repo: "missing", file }] },
      ),
      "Репо не найден: missing",
    );
  }

  assert.equal(
    await runCardTool(
      index,
      "cycles",
      { queries: [{}] },
    ),
    "cycles 0",
  );

  assert.equal(
    await runCardTool(
      index,
      "cycles",
      { queries: [{ file: "a.js" }] },
    ),
    "Файл не найден: a.js",
  );

  assert.equal(
    await runCardTool(
      index,
      "cycles",
      { queries: [{ scope: "repo", repo: "missing", file: "a.js" }] },
    ),
    "cycles repo 0",
  );
});
