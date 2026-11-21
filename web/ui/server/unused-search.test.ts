import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import { openIndex, writeRepo } from "../../../src/sqlite/store.ts";
import { collectUnusedHits, searchCollector } from "./search-store.ts";

it("counts unused declarations while reading signatures only for the requested page", () => {
  const db = openIndex(":memory:");

  const facts: Record<string, Fact[]> = {
    "prod.ts": [
      ...Array.from({ length: 200 }, (_, index): Fact => ({
        role: "decl",
        name: `unused-${index}`,
        symbol: `unused-${index}`,
        line: index + 1,
        signature: "()",
      })),
      { role: "decl", name: "used", symbol: "used", line: 201 },
      { role: "decl", name: "test-only", symbol: "test-only", line: 202 },
      { role: "decl", name: "empty", symbol: "", line: 203 },
    ],
    "caller.ts": [
      {
        role: "call",
        name: "used",
        symbol: "call",
        line: 1,
        origin: { file: "prod.ts", symbol: "used" },
      },
      {
        role: "call",
        name: "empty",
        symbol: "empty-call",
        line: 2,
        origin: { file: "prod.ts", symbol: "" },
      },
    ],
    "test.ts": [
      {
        role: "call",
        name: "test-only",
        symbol: "test-call",
        line: 1,
        origin: { file: "prod.ts", symbol: "test-only" },
      },
      { role: "decl", name: "test", symbol: "test", line: 2 },
    ],
  };

  try {
    writeRepo(
      db,
      "app",
      {
        fileMap: Object.fromEntries(
          Object.keys(facts).map((id) => [
            id,
            {
              id,
              absPath: `/app/${id}`,
              out: [],
              in: [],
              exports: {},
              ...(id === "test.ts" ? { tag: "test" as const } : {}),
            },
          ]),
        ),
        factsMap: Object.fromEntries(
          Object.entries(facts).map(([id, rows]) => [id, { facts: rows }]),
        ),
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root: "/app", at: "test", configuration: {} },
    );

    let signatures = 0;

    db.function("read_signature", (value: string | null) => {
      signatures += 1;

      return value;
    });

    db.exec(`CREATE TEMP VIEW decl AS SELECT fact_id,
      read_signature(signature) AS signature FROM main.decl`);

    for (const [page, expected] of [
      [0, 50],
      [1, 50],
      [4, 3],
      [5, 0],
    ]) {
      signatures = 0;
      const collector = searchCollector(page, 50);

      collectUnusedHits(
        db,
        "workspace",
        { tokens: [{ kind: "repo", value: "app" }], pending: null, draft: "" },
        collector,
      );

      const hits = [...collector.groups.values()].flatMap(
        (group) => group.hits,
      );

      assert.equal(collector.total, 203);
      assert.equal(hits.length, expected);

      assert.ok(
        signatures <= expected * 3,
        `прочитано сигнатур: ${signatures}`,
      );

      if (page === 0) assert.equal(hits[0]?.text, "unused-0 ()");

      if (page === 4) {
        assert.deepEqual(
          hits.map((hit) => hit.text),
          ["test-only", "empty", "test"],
        );
      }
    }
  }

  finally {
    db.close();
  }
});
