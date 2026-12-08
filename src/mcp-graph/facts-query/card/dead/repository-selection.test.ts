import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { mapsOf } from "../context/sql-fixture.ts";
import { decl, fact, project } from "../fixture.ts";

async function withSources(
  graphs: GraphData[],
  run: (source: QuerySource) => Promise<void>,
) {
  const db = openIndex(":memory:");

  try {
    const stored = graphs.map((graph) => {
      const repo = graph.repo ?? "app";

      writeRepo(
        db,
        repo,
        mapsOf(graph),
        {
          root: graph.meta.root,
          at: "dead-src",
        },
      );

      const saved = graphFromMaps(
        readFileSkeleton(db, repo),
        {},
        graph.meta,
        { repo: graph.repo },
      );

      return { ...saved, sql: { db, repo } };
    });

    const memory = indexFromMaps(graphs, { root: "/fixture" });
    const sql = { ...indexFromMaps(stored, memory.meta), db };

    for (const source of [memory, sql]) await run(source);
  }

  finally {
    db.close();
  }
}

function scopedGraph(repo = "app") {
  const root = `/fixture/${repo}`;

  const target = decl(
    "area/used.js",
    "usedOutside",
    1,
  );

  const graph = project(
    {
      "area/a.js": {
        absPath: `${root}/area/a.js`,
        facts: [
          decl(
            "area/a.js",
            `${repo}Direct`,
            1,
          ),
        ],
      },
      "area/nested/b.js": {
        absPath: `${root}/area/nested/b.js`,
        facts: [
          decl(
            "area/nested/b.js",
            `${repo}Nested`,
            1,
          ),
        ],
      },
      "area/used.js": {
        absPath: `${root}/area/used.js`,
        facts: [target],
      },
      "area2/a.js": {
        absPath: `${root}/area2/a.js`,
        facts: [
          decl(
            "area2/a.js",
            `${repo}Neighbor`,
            1,
          ),
        ],
      },
      "outside.js": {
        absPath: `${root}/outside.js`,
        facts: [
          fact(
            "outside.js",
            "call",
            "usedOutside",
            2,
            {
              origin: { file: "area/used.js", symbol: target.symbol, repo },
            },
          ),
        ],
      },
      "empty.js": { absPath: `${root}/empty.js`, facts: [] },
    },
    root,
  );

  graph.repo = repo;

  return graph;
}

it("requires src and rejects the removed file and symbol selectors before querying", async () => {
  await withSources([scopedGraph()], async (source) => {
    for (const query of [{}, { src: "" }, { src: "   " }]) {
      const text = await runCardTool(
        source,
        "dead",
        { queries: [query] },
      );

      assert.match(text, /^invalid-input: queries\[0\]\.src/);
    }

    for (const removed of [{ file: "area/a.js" }, { symbol: "appDirect" }]) {
      const text = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "area", ...removed }],
        },
      );

      assert.match(text, /^invalid-input:/);
    }
  });
});

it("selects exact files and nested folders without neighboring prefixes in maps and SQLite", async () => {
  await withSources([scopedGraph()], async (source) => {
    for (const src of ["area", "area/", "area//", "./area"]) {
      const text = await runCardTool(
        source,
        "dead",
        { queries: [{ src }] },
      );

      assert.match(text, /appDirect/);
      assert.match(text, /appNested/);
      assert.doesNotMatch(text, /appNeighbor|usedOutside/);
      assert.match(text, /dead prod=4 test=0/);
      assert.match(text, /kinds file=2 export=0 import=0 decl=2/);
    }

    const file = await runCardTool(
      source,
      "dead",
      {
        queries: [{ src: "area/a.js" }],
      },
    );

    assert.match(file, /appDirect/);
    assert.doesNotMatch(file, /appNested|appNeighbor|usedOutside/);

    for (const src of ["area/a", "are", "missing", "area/missing.js"]) {
      const missing = await runCardTool(
        source,
        "dead",
        { queries: [{ src }] },
      );

      assert.equal(missing, `Путь не найден: ${src}`);
    }

    const empty = await runCardTool(
      source,
      "dead",
      {
        queries: [{ src: "empty.js" }],
      },
    );

    assert.match(empty, /dead prod=1 test=0/);
    assert.match(empty, /kinds file=1 export=0 import=0 decl=0/);
  });
});

it("selects absolute file and folder paths and explicit root scopes", async () => {
  await withSources([scopedGraph()], async (source) => {
    for (const src of ["/fixture/app/area", "/fixture/app/area/"]) {
      const text = await runCardTool(
        source,
        "dead",
        { queries: [{ src }] },
      );

      assert.match(text, /appDirect/);
      assert.match(text, /appNested/);
      assert.doesNotMatch(text, /appNeighbor/);
    }

    const file = await runCardTool(
      source,
      "dead",
      {
        queries: [{ src: "/fixture/app/area/a.js" }],
      },
    );

    assert.match(file, /appDirect/);
    assert.doesNotMatch(file, /appNested/);

    for (const src of [".", "./", "/fixture/app", "/fixture/app/"]) {
      const text = await runCardTool(
        source,
        "dead",
        { queries: [{ src }] },
      );

      assert.match(text, /appDirect/);
      assert.match(text, /appNested/);
      assert.match(text, /appNeighbor/);
    }
  });
});

it("retains repo disambiguation for identical relative paths and isolates absolute paths", async () => {
  await withSources(
    [scopedGraph("left"), scopedGraph("right")],
    async (source) => {
      const all = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "area/a.js" }],
        },
      );

      assert.match(all, /leftDirect/);
      assert.match(all, /rightDirect/);
      assert.match(all, /^repo left$/m);
      assert.match(all, /^repo right$/m);

      for (const src of ["area/a.js", "/fixture/right/area/a.js"]) {
        const right = await runCardTool(
          source,
          "dead",
          {
            queries: [{ src, repo: "right" }],
          },
        );

        assert.match(right, /rightDirect/);
        assert.doesNotMatch(right, /leftDirect/);
      }

      const absolute = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "/fixture/left/area" }],
        },
      );

      assert.match(absolute, /leftDirect|leftNested/);
      assert.doesNotMatch(absolute, /rightDirect|rightNested/);

      const unknownRepo = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "area", repo: "missing" }],
        },
      );

      assert.equal(unknownRepo, "Репо не найден: missing");
    },
  );
});
