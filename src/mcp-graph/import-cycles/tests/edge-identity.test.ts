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

type Pair = readonly [string, string];

function collisionGraph(pairs: readonly Pair[], reverse: boolean) {
  const entries = pairs.map(
    ([from, to], index) =>
      [
        from,
        file(from, {
          out: [
            { to, kind: "import", specifiers: [], line: index + 1 },
            { to, kind: "import", specifiers: [], line: 99 },
          ],
        }),
      ] as const,
  );

  return graphFromMaps(
    Object.fromEntries(reverse ? entries.reverse() : entries),
    {},
    { root: "/fixture/app" },
    { repo: "app" },
  );
}

for (const mode of ["local", "federated"] as const) {
  for (const reverse of [false, true]) {
    it(`cycles preserves colliding ${mode} edge tuples in ${reverse ? "reverse" : "forward"} file order`, async () => {
      const separator = mode === "local" ? "|" : "|app|";

      const pairs: Pair[] = [
        [`a.js${separator}b.js`, "c.js"],
        ["c.js", `a.js${separator}b.js`],
        ["a.js", `b.js${separator}c.js`],
        [`b.js${separator}c.js`, "a.js"],
      ];

      const app = collisionGraph(pairs, reverse);

      const lib = graphFromMaps(
        { "empty.js": file("empty.js") },
        {},
        { root: "/fixture/lib" },
        { repo: "lib" },
      );

      const graphs = [app, lib];
      const db = openIndex(":memory:");

      try {
        for (const graph of graphs) {
          writeRepo(
            db,
            graph.repo!,
            mapsOf(graph),
            { root: graph.meta.root, at: "edge-identity" },
          );
        }

        const sources = [
          indexFromMaps(graphs, { root: "/fixture" }),
          sqlIndex(
            db,
            "/fixture",
            graphs.map((graph) => graph.repo!),
          ),
        ];

        const expected = new Set([
          "cycles 4",
          "repo app",
          ...pairs.map(([from, to], index) => ` ${from}:${index + 1} → ${to}`),
        ]);

        const replies: string[] = [];

        for (const source of sources) {
          const text = await runCardTool(
            source,
            "cycles",
            { queries: [mode === "local" ? { repo: "app" } : {}] },
          );

          assert.deepEqual(new Set(text.split("\n").filter(Boolean)), expected);
          assert.doesNotMatch(text, /:99\b/);
          replies.push(text);
        }

        assert.equal(replies[0], replies[1]);
      }

      finally {
        db.close();
      }
    });
  }
}

for (const reverse of [false, true]) {
  it(`cycles preserves colliding repository pairs in ${reverse ? "reverse" : "forward"} root order`, async () => {
    const pairs: Pair[] = [
      ["a|b", "c"],
      ["c", "a|b"],
      ["a", "b|c"],
      ["b|c", "a"],
    ];

    const roots = pairs.map(([name, to]) => ({
      name,
      path: `/fixture/${name}`,
      out: [
        { to, kind: "import" as const, n: 1 },
        { to, kind: "import" as const, n: 2 },
      ],
    }));

    const source = indexFromMaps([], {
      root: "/fixture",
      roots: reverse ? roots.reverse() : roots,
    });

    const text = await runCardTool(
      source,
      "cycles",
      { queries: [{ scope: "repo" }] },
    );

    assert.deepEqual(
      new Set(text.split("\n").filter(Boolean)),
      new Set([
        "cycles repo 4",
        " a|b → c",
        " c → a|b",
        " a → b|c",
        " b|c → a",
      ]),
    );
  });
}

it("cycles deduplicates only identical edge kinds and retains their first source line", async () => {
  const app = graphFromMaps(
    {
      "a.js": file("a.js", {
        out: [
          { to: "b.js", kind: "import", specifiers: [], line: 1 },
          { to: "b.js", kind: "import", specifiers: [], line: 99 },
          { to: "b.js", kind: "reexport", specifiers: [], line: 3 },
        ],
      }),
      "b.js": file("b.js", {
        out: [{ to: "a.js", kind: "import", specifiers: [], line: 4 }],
      }),
    },
    {},
    { root: "/fixture/app" },
    { repo: "app" },
  );

  const lib = graphFromMaps(
    {},
    {},
    { root: "/fixture/lib" },
    { repo: "lib" },
  );

  const db = openIndex(":memory:");

  try {
    for (const graph of [app, lib]) {
      writeRepo(
        db,
        graph.repo!,
        mapsOf(graph),
        { root: graph.meta.root, at: "edge-identity" },
      );
    }

    for (const source of [
      indexFromMaps([app, lib], { root: "/fixture" }),
      sqlIndex(
        db,
        "/fixture",
        ["app", "lib"],
      ),
    ]) {
      for (const query of [{}, { repo: "app" }]) {
        assert.equal(
          await runCardTool(
            source,
            "cycles",
            { queries: [query] },
          ),
          [
            "cycles 3",
            "repo app",
            " a.js",
            "  → b.js",
            "   1 3",
            "",
            " b.js:4 → a.js",
          ].join("\n"),
        );
      }
    }
  }

  finally {
    db.close();
  }
});
