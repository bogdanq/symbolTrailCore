/** Публичные MCP-входы сохраняют результаты и ограничивают число адресных чтений. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { embed } from "../../code-index/chunk/index.ts";
import { collectDelivery } from "../context-delivery-fixture.ts";
import { runCardTool } from "../dispatch.ts";
import { resolvePointsQuery } from "./search/resolve.ts";
import {
  batchGraph,
  HISTORY_SHA,
  POINT_COUNT,
  withSqlGraph,
} from "./batch-read/fixture.ts";

function declarationReads(reads: readonly string[]): string[] {
  return reads.filter(
    (sql) =>
      sql.includes("f.role = 'decl'") &&
      (sql.includes("WITH selected") ||
        sql.includes("f.symbol = ?") ||
        sql.includes(
          "f.symbol_id = (SELECT id FROM fact_string WHERE value = ?)",
        )),
  );
}

function assertBatchedDeclarations(
  reads: readonly string[],
  max: number,
): void {
  const declarations = declarationReads(reads);

  assert.ok(declarations.length > 0, "declarations were not read");

  assert.ok(
    declarations.length <= max,
    `${declarations.length} declaration reads`,
  );

  assert.ok(declarations.every((sql) => sql.includes("WITH selected")));
}

it("batches issue and sha declarations across overlapping commits through direct resolution", async () => {
  const graph = batchGraph();

  await withSqlGraph(graph, async ({ index, reads }) => {
    for (const selector of [{ issue: "GRAPH-1" }, { sha: HISTORY_SHA }]) {
      const query = { ...selector, limit: Number.MAX_SAFE_INTEGER };
      const expected = await resolvePointsQuery(graph, query);
      reads.length = 0;

      assert.deepEqual(await resolvePointsQuery(index, query), expected);
      assert.equal(expected.count, POINT_COUNT);
      assertBatchedDeclarations(reads, 3);
    }
  });
});

it("batches symbol names for the complete semantic selection", async () => {
  const graph = batchGraph();
  const embedding = await embed("batchprobe", { query: true });

  graph.chunkMap!.chunks = graph.chunkMap!.chunks.map((chunk) => ({
    ...chunk,
    embedding,
  }));

  await withSqlGraph(graph, async ({ index, reads }) => {
    const result = await resolvePointsQuery(index, {
      q: "batchprobe",
      limit: Number.MAX_SAFE_INTEGER,
    });

    assert.equal(result.count, POINT_COUNT);
    assert.ok(result.hits.every((hit) => hit.name === "run"));

    assert.equal(
      reads.filter((sql) => sql.includes("SELECT name FROM fact")).length,
      0,
    );

    assert.equal(
      reads.filter((sql) =>
        sql.includes("SELECT f.repo, f.file, f.symbol, f.name"),
      ).length,
      3,
    );
  });
});

it("batches declarations and impact relations when rendering find(name) and dead pages", async () => {
  const graph = batchGraph();

  await withSqlGraph(graph, async ({ index, reads }) => {
    for (const [tool, query] of [
      ["find", { name: "run", raw: true, more: "all" }],
      ["dead", { src: ".", more: "all" }],
    ] as const) {
      const args = { queries: [query] };

      const expected = await runCardTool(
        graph,
        tool,
        args,
      );

      reads.length = 0;

      const actual = await runCardTool(
        index,
        tool,
        args,
      );

      assert.equal(actual, expected);
      assertBatchedDeclarations(reads, 3);

      if (tool === "find") {
        assert.equal(
          reads.filter((sql) => sql.includes("WITH targets")).length,
          3,
        );
      }
    }
  });
});

it("batches each parent level for issue and semantic grouping with maps/SQL parity", async () => {
  const graph = batchGraph({ parents: true });
  const embedding = await embed("todo", { query: true });

  graph.chunkMap!.chunks = graph.chunkMap!.chunks.map((chunk) => ({
    ...chunk,
    embedding,
  }));

  await withSqlGraph(graph, async ({ index, reads }) => {
    for (const query of [{ issue: "GRAPH-1" }, { q: "todo" }]) {
      const args = { queries: [{ ...query, more: "all" }] };

      const expected = await runCardTool(
        graph,
        "find",
        args,
      );

      reads.length = 0;

      const actual = await runCardTool(
        index,
        "find",
        args,
      );

      assert.equal(actual, expected);
      assert.match(actual, /grouping.*raw=405.*points=405/);
      assertBatchedDeclarations(reads, 6);
    }
  });
});

it("find groups span-suffixed parents by the nearest preceding declaration without mixing symbol prefixes", async () => {
  const graph = batchGraph({ parents: true });
  const facts = graph.factsMap["a.js"]!.facts;
  const host = facts[0]!;
  const point = facts[1]!;
  const parentSymbol = host.symbol;

  Object.assign(host, {
    symbol: `${parentSymbol}/30`,
    span_start: 30,
    span_end: 50,
    line: 3,
  });

  Object.assign(point, { span_start: 40, span_end: 41, line: 4 });

  facts.push(
    { ...host, symbol: `${parentSymbol}/10`, span_start: 10, line: 1 },
    { ...host, symbol: `${parentSymbol}/60`, span_start: 60, line: 6 },
    {
      ...host,
      symbol: `${parentSymbol}Extra/35`,
      name: "unrelated",
      span_start: 35,
      line: 2,
    },
  );

  graph.gitMap!.sha_points[HISTORY_SHA] = [
    { file: "a.js", symbol: point.symbol },
  ];

  const args = { queries: [{ sha: HISTORY_SHA }] };

  const expected = await runCardTool(
    graph,
    "find",
    args,
  );

  assert.match(expected, /^points=1 files=1/m);
  assert.match(expected, /a\.js:3 decl host0 @30-50/);
  assert.doesNotMatch(expected, /unrelated/);

  await withSqlGraph(graph, async ({ index }) => {
    assert.equal(
      await runCardTool(
        index,
        "find",
        args,
      ),
      expected,
    );
  });
});

it("returns all outgoing target addresses and batches their definitions", async () => {
  const graph = batchGraph({ calls: true });

  await withSqlGraph(graph, async ({ index, reads }) => {
    const args = {
      queries: [
        {
          file: "caller.js",
          symbol: "entry",
          direction: "outgoing",
          more: "all",
        },
      ],
    };

    const expected = await collectDelivery(
      graph,
      "context",
      args,
    );

    assert.match(expected, new RegExp(`^outgoing ${POINT_COUNT}$`, "m"));

    const addresses = new Set(
      [...expected.matchAll(/→ run [^:\n]+:(\d+)/g)].map((match) => match[1]),
    );

    assert.equal(addresses.size, POINT_COUNT);
    reads.length = 0;

    assert.equal(
      await collectDelivery(
        index,
        "context",
        args,
      ),
      expected,
    );

    assert.equal(
      declarationReads(reads).filter((sql) => sql.includes("LIMIT 1")).length,
      1,
    );

    assertBatchedDeclarations(
      reads.filter((sql) => !sql.includes("LIMIT 1")),
      3,
    );
  });
});
