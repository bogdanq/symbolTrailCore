/** Public find and SQL resolution must not confuse complete selection with KNN k. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { embed } from "../../../code-index/chunk";
import { openIndex, writeRepo, type RepoMaps } from "../../../sqlite/store";
import { parseMcpCall } from "../../cli/parse-call";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../load";
import { readFileSkeleton } from "../../../sqlite/store";
import type { LoadedIndex } from "../../types";
import { resolvePointsQuery } from "../search/resolve";
import { observeSql } from "../batch-read/fixture.ts";

type Row = {
  repo?: string;
  file: string;
  name: string;
  line: number;
  embedding?: number[];
  text?: string;
  test?: boolean;
};

async function withIndex(
  rows: Row[],
  run: (index: LoadedIndex) => Promise<void>,
): Promise<void> {
  const db = openIndex(":memory:");
  const repos = new Map<string, RepoMaps>();

  function maps(repo: string): RepoMaps {
    const found = repos.get(repo);

    if (found) return found;

    const created: RepoMaps = {
      fileMap: {},
      factsMap: {},
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    repos.set(repo, created);

    return created;
  }

  maps("app").fileMap["a.js"] = {
    id: "a.js",
    absPath: "/app/a.js",
    in: [],
    out: [],
    exports: {},
  };

  for (const row of rows) {
    const repo = row.repo ?? "app";
    const target = maps(repo);
    const symbol = `${row.file}///${row.name}/function`;

    target.fileMap[row.file] ??= {
      id: row.file,
      absPath: `/${repo}/${row.file}`,
      in: [],
      out: [],
      exports: {},
      ...(row.test ? { tag: "test" as const } : {}),
    };

    const facts = (target.factsMap[row.file] ??= { facts: [] }).facts;

    facts.push({
      role: "decl",
      declKind: "function",
      name: row.name,
      symbol,
      line: row.line,
    });

    target.chunkMap.chunks.push({
      file: row.file,
      symbol,
      line: row.line,
      span_start: row.line,
      span_end: row.line + 1,
      text: row.text ?? "opaque payload",
      embedding: row.embedding,
    });
  }

  try {
    const graphs = [...repos].map(([repo, data]) => {
      writeRepo(
        db,
        repo,
        data,
        { root: `/${repo}`, at: "fixture" },
      );

      const graph = graphFromMaps(
        readFileSkeleton(db, repo),
        {},
        { root: `/${repo}` },
      );

      graph.repo = repo;
      graph.sql = { db, repo };

      return graph;
    });

    const index = indexFromMaps(graphs, {
      root: "/fixture",
      version: "fixture-v1",
      roots: [...repos.keys()].map((name) => ({ name, path: `/${name}` })),
    });

    index.db = db;
    index.dbPath = ":memory:";
    await run(index);
  }

  finally {
    db.close();
  }
}

describe("find semantic SQL selection", () => {
  it("returns no-semantic for an empty chunk index through public find(q)", async () => {
    await withIndex([], async (index) => {
      assert.equal(
        await runCardTool(
          index,
          "find",
          { queries: [{ q: "todo" }] },
        ),
        "no-semantic",
      );
    });
  });

  it("keeps more than 4096 vector-only hits and serves the complete continuation", async () => {
    const embedding = await embed("vector probe", { query: true });

    const rows = Array.from({ length: 4100 }, (_, offset) => ({
      file: "a.js",
      name: `f${offset}`,
      line: offset + 1,
      embedding,
    }));

    await withIndex(rows, async (index) => {
      const selection = await resolvePointsQuery(index, {
        q: "vector probe",
        limit: Number.MAX_SAFE_INTEGER,
      });

      assert.equal(selection.hits.length, rows.length);

      assert.equal(
        new Set(selection.hits.map((hit) => hit.symbol)).size,
        rows.length,
      );

      const first = await runCardTool(
        index,
        "find",
        { queries: [{ q: "vector probe" }] },
      );

      assert.match(first, /^points 4100 · 1 files/m);

      const page = first.split("\n").find((line) => line.startsWith("page "));

      assert.ok(page);
      const parsed = parseMcpCall(page.slice(5));
      assert.ok(!("error" in parsed));

      const complete = await runCardTool(
        index,
        parsed.tool,
        parsed.args,
      );

      const locations = (first + "\n" + complete)
        .split("\n")
        .filter((line) => /^\s+\d+$/.test(line))
        .map((line) => Number(line.trim()));

      assert.deepEqual(
        locations,
        rows.map((row) => row.line),
      );

      assert.ok(!complete.includes("page "));
    });
  });

  it("fills a filtered vector selection beyond 4096 nearer excluded hits", async () => {
    const embedding = await embed("vector probe", { query: true });

    const far = embedding.map((value) => -value);

    const middle = embedding.map((_, index) =>
      index === 0 ? -embedding[1]! : index === 1 ? embedding[0]! : 0,
    );

    const rows: Row[] = [
      { file: "allowed.ts", name: "first", line: 1, embedding },
      { file: "allowed.ts", name: "last", line: 2, embedding: far },
      {
        file: "allowed.test.ts",
        name: "testOnly",
        line: 1,
        embedding,
        test: true,
      },
      {
        repo: "other",
        file: "allowed.ts",
        name: "otherRepo",
        line: 1,
        embedding,
      },
      ...Array.from({ length: 4100 }, (_, offset) => ({
        file: "excluded.js",
        name: `hidden${offset}`,
        line: offset + 1,
        embedding: middle,
      })),
    ];

    await withIndex(rows, async (index) => {
      for (const limit of [10, Number.MAX_SAFE_INTEGER]) {
        const result = await resolvePointsQuery(index, {
          q: "vector probe file:allowed* lang:ts repo:app",
          limit,
        });

        assert.deepEqual(
          result.hits.map((hit) => hit.name),
          ["first", "last"],
        );

        assert.ok(
          result.hits.every(
            (hit) => hit.repo === "app" && hit.file === "allowed.ts",
          ),
        );
      }

      const tests = await resolvePointsQuery(index, {
        q: "vector probe file:allowed* lang:ts repo:app",
        include: ["test"],
        limit: 10,
      });

      assert.deepEqual(
        new Set(tests.hits.map((hit) => hit.name)),
        new Set(["first", "last", "testOnly"]),
      );

      const absent = await resolvePointsQuery(index, {
        q: "vector probe file:missing* repo:app",
        limit: Number.MAX_SAFE_INTEGER,
      });

      assert.equal(absent.why?.reason, "no-semantic");
    });
  });

  it("returns no-semantic for text and declaration-name matches without indexed vectors", async () => {
    await withIndex(
      [{ file: "a.js", name: "opaquePayload", line: 1 }],
      async (index) => {
        const card = await runCardTool(
          index,
          "find",
          { queries: [{ q: "opaque" }] },
        );

        assert.equal(card, "no-semantic");

        assert.equal(
          await runCardTool(
            index,
            "find",
            { queries: [{ q: "opaque payload" }] },
          ),
          "no-semantic",
        );
      },
    );
  });

  it("ranks public find(q) by vectors without text or declaration-name SQL", async () => {
    const phrase = "collect diff";
    const embedding = await embed(phrase, { query: true });

    await withIndex(
      [
        {
          file: "a.js",
          name: "collectDiff",
          line: 1,
          text: phrase,
          embedding: embedding.map((value) => -value),
        },
        { file: "a.js", name: "semanticMatch", line: 2, embedding },
        { file: "a.js", name: "collectDiffPaths", line: 3, text: phrase },
      ],
      async (index) => {
        const reads = observeSql(index.db!);

        const result = await resolvePointsQuery(index, { q: phrase });

        assert.deepEqual(
          result.hits.map((hit) => hit.name),
          ["semanticMatch", "collectDiff"],
        );

        const card = await runCardTool(
          index,
          "find",
          { queries: [{ q: phrase, raw: true }] },
        );

        assert.ok(
          card.indexOf("semanticMatch") >= 0 &&
            card.indexOf("semanticMatch") < card.indexOf("collectDiff"),
          card,
        );

        assert.ok(!card.includes("collectDiffPaths"));

        assert.equal(
          reads.filter((sql) =>
            /chunk_fts|bm25|c\.symbol IS NOT NULL/.test(sql),
          ).length,
          0,
        );
      },
    );
  });

  it("uses vectors for a non-Latin phrase without shared text tokens", async () => {
    const phrase = "отклонить пустое значение";
    const embedding = await embed(phrase, { query: true });

    await withIndex(
      [{ file: "a.js", name: "semanticMatch", line: 1, embedding }],
      async (index) => {
        const card = await runCardTool(
          index,
          "find",
          { queries: [{ q: phrase }] },
        );

        assert.match(card, /^semanticMatch\s+a.js:1/m);
      },
    );
  });
});
