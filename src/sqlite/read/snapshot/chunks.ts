import type { Chunk, ChunkMap } from "../../../code-index/chunk";
import type { IndexDb } from "../../open";
import { hasVectorSearch } from "../../vec";
import { embeddingFromBlob } from "../../vector-codec";

export function readChunks(db: IndexDb, repoName: string): ChunkMap {
  const vectors = hasVectorSearch(db);
  const embedding = vectors ? "v.embedding" : "NULL AS embedding";
  const join = vectors ? "LEFT JOIN chunk_vec v ON v.chunk_id = c.id" : "";

  const rows = db
    .prepare(
      `SELECT c.file, c.symbol, c.line, c.span_start, c.span_end, c.text, ${embedding}
       FROM chunk c
       ${join}
       WHERE c.repo = ?
       ORDER BY c.id`,
    )
    .all(repoName) as {
    file: string;
    symbol: string | null;
    line: number;
    span_start: number;
    span_end: number;
    text: string;
    embedding: Buffer | null;
  }[];

  const chunks: Chunk[] = rows.map((row) => {
    const chunk: Chunk = {
      file: row.file,
      line: row.line,
      span_start: row.span_start,
      span_end: row.span_end,
      text: row.text,
    };

    if (row.symbol != null) chunk.symbol = row.symbol;

    const embedding = embeddingFromBlob(row.embedding);

    if (embedding) chunk.embedding = embedding;

    return chunk;
  });

  return { chunks };
}
