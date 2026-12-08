import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { asIndex } from "../../load";
import { withQueryRead } from "../../store";
import { usageCounts } from "../shared";
import { usedBySites } from "./used-by";
import { collectUnusedCatalog } from "./unused/model";
import { decl, fact, project } from "../card/fixture.ts";
import { mapsOf, sqlIndex } from "../card/context/sql-fixture.ts";

it("keeps prod/test counts for calls, reads and types in maps and SQLite", () => {
  const target = decl(
    "target.js",
    "target",
    1,
  );

  const testOnly = decl(
    "target.js",
    "testOnly",
    2,
  );

  const origin = { file: "target.js", symbol: target.symbol };

  const graph = project({
    "target.js": [target, testOnly],
    "consumer.js": [
      fact(
        "consumer.js",
        "call",
        "target",
        1,
        { origin },
      ),
      fact(
        "consumer.js",
        "ref",
        "target",
        2,
        { origin },
      ),
      fact(
        "consumer.js",
        "type",
        "target",
        3,
        { origin },
      ),
    ],
    "consumer.test.js": {
      tag: "test",
      facts: [
        fact(
          "consumer.test.js",
          "call",
          "target",
          1,
          { origin },
        ),
        fact(
          "consumer.test.js",
          "ref",
          "target",
          2,
          { origin },
        ),
        fact(
          "consumer.test.js",
          "type",
          "target",
          3,
          { origin },
        ),
        fact(
          "consumer.test.js",
          "type",
          "testOnly",
          4,
          {
            origin: { file: "target.js", symbol: testOnly.symbol },
          },
        ),
      ],
    },
  });

  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      mapsOf(graph),
      {
        root: graph.meta.root,
        at: "unused-symbol-roles",
      },
    );

    const sql = sqlIndex(db, graph.meta.root);

    for (const source of [graph, sql]) {
      withQueryRead(() => {
        const sites = usedBySites(source, {
          file: "target.js",
          name: target.name,
          symbol: target.symbol,
        });

        assert.deepEqual(usageCounts(source, sites), { prod: 3, test: 3 });
        assert.equal(sites.length, 6);

        const onlyTest = usedBySites(source, {
          file: "target.js",
          name: testOnly.name,
          symbol: testOnly.symbol,
        });

        assert.deepEqual(usageCounts(source, onlyTest), { prod: 0, test: 1 });
        assert.equal(onlyTest.length, 1);
        assert.equal(onlyTest[0]?.role, "type");

        const catalog = collectUnusedCatalog(
          source,
          asIndex(source).graphs.map((graph) => ({ id: "target.js", graph })),
        );

        assert.deepEqual(
          catalog.hits.map((hit) => hit.name),
          ["testOnly"],
        );
      });
    }
  }

  finally {
    db.close();
  }
});
