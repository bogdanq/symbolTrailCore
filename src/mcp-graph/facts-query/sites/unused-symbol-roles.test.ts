import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { graphQuery } from "../index.ts";
import { decl, fact, project } from "../card/fixture.ts";
import { mapsOf, sqlIndex } from "../card/callers/sql-fixture.ts";

it("keeps full prod/test usage counts across symbol selection limits for calls, reads and types", () => {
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
      for (const limit of [1, 80]) {
        const env = graphQuery(source, {
          file: "target.js",
          symbol: "target",
          view: "unused",
          include: ["test"],
          limit,
        });

        assert.deepEqual(env.counts, { prod: 3, test: 3 });
        assert.equal(env.count, Math.min(limit, 6));
        assert.equal(env.sites.length, Math.min(limit, 6));
      }

      const onlyTest = graphQuery(source, {
        file: "target.js",
        symbol: "testOnly",
        view: "unused",
        include: ["test"],
      });

      assert.deepEqual(onlyTest.counts, { prod: 0, test: 1 });
      assert.equal(onlyTest.sites[0]?.role, "type");

      const catalog = graphQuery(source, {
        file: "target.js",
        view: "unused",
      });

      assert.deepEqual(
        catalog.hits?.map((hit) => hit.name),
        ["testOnly"],
      );
    }
  }

  finally {
    db.close();
  }
});
