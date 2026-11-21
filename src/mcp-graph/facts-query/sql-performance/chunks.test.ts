/** Векторный поиск не читает текстовый индекс и не сканирует имена объявлений. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { batchGraph, withSqlGraph } from "../batch-read/fixture.ts";
import { rankChunksSql } from "../../chunk-search.ts";
import { embed } from "../../../code-index/chunk/index.ts";

it("returns vector candidates without lexical scans or extra text hydration", async () => {
  const graph = batchGraph();
  const embedding = await embed("semantic probe", { query: true });

  graph.chunkMap!.chunks = graph.chunkMap!.chunks.map((chunk, index) => ({
    ...chunk,
    symbol: `a.js///collectDiffPaths${index}/function`,
    text: "payload without query words",
    embedding,
  }));

  await withSqlGraph(graph, async ({ db, reads }) => {
    const ranked = await rankChunksSql(db, {
      phrase: "semantic probe",
      allow: [{ repo: "app", file: "a.js" }],
      includeTest: false,
      limit: 12,
    });

    assert.equal(ranked.length, 12);

    assert.ok(
      ranked.every((row) => row.text === "payload without query words"),
    );

    assert.equal(
      reads.filter((sql) => /chunk_fts|bm25|c\.symbol IS NOT NULL/.test(sql))
        .length,
      0,
    );

    assert.equal(
      reads.filter((sql) => sql.includes("SELECT id, text FROM chunk")).length,
      0,
    );
  });
});
