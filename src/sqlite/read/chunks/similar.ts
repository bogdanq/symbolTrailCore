import type { IndexDb } from "../../open";
import { hasVectorSearch } from "../../vec";
import type { ChunkHit } from "../chunk-types";

const DEFAULT_SIMILAR_LIMIT = 10;

function excludedSites(sites: SimilarChunkQuery["exclude"]) {
  return {
    sql:
      sites.length > 0
        ? `NOT ((c.file, c.line) IN (${sites.map(() => "(?, ?)").join(", ")}))`
        : "1",
    parameters: sites.flatMap((site) => [site.file, site.line]),
  };
}

export type SimilarChunkQuery = {
  repo: string;
  selfFile: string;
  selfSymbol?: string;
  /** (file, line) уже в sites — не показывать как similar. */
  exclude: { file: string; line: number }[];
  includeTest: boolean;
  limit?: number;
};

function readSelfEmbeddingBlob(
  db: IndexDb,
  repo: string,
  file: string,
  symbol?: string,
): Buffer | undefined {
  const row = (
    symbol != null
      ? db
          .prepare(
            `SELECT v.embedding AS embedding
             FROM chunk c
             JOIN chunk_vec v ON v.chunk_id = c.id
             WHERE c.repo = ? AND c.file = ? AND c.symbol = ?`,
          )
          .get(
            repo,
            file,
            symbol,
          )
      : db
          .prepare(
            `SELECT v.embedding AS embedding
             FROM chunk c
             JOIN chunk_vec v ON v.chunk_id = c.id
             WHERE c.repo = ? AND c.file = ? AND c.symbol IS NULL`,
          )
          .get(repo, file)
  ) as { embedding: Buffer } | undefined;

  if (!row?.embedding) return undefined;

  return Buffer.isBuffer(row.embedding)
    ? row.embedding
    : Buffer.from(row.embedding as ArrayBuffer);
}

/** Cosine KNN по сохранённому blob; self и sites исключены; кап 10. Синхронно. */
export function readSimilarChunks(
  db: IndexDb,
  opts: SimilarChunkQuery,
): (ChunkHit & { distance: number })[] {
  if (!hasVectorSearch(db)) return [];

  const selfBlob = readSelfEmbeddingBlob(
    db,
    opts.repo,
    opts.selfFile,
    opts.selfSymbol,
  );

  if (!selfBlob) return [];

  const testClause = opts.includeTest ? "1" : "f.tag IS NULL";

  const selfClause =
    opts.selfSymbol != null
      ? "(c.file = ? AND c.symbol = ?)"
      : "(c.file = ? AND c.symbol IS NULL)";

  const selfParams =
    opts.selfSymbol != null
      ? [opts.selfFile, opts.selfSymbol]
      : [opts.selfFile];

  const excluded = excludedSites(opts.exclude);

  const limit = opts.limit ?? DEFAULT_SIMILAR_LIMIT;
  const k = limit + 1 + opts.exclude.length;

  const sql = `
    WITH knn AS (
      SELECT chunk_id, distance
      FROM chunk_vec
      WHERE embedding MATCH ?
        AND k = ?
        AND repo = ?
    )
    SELECT c.repo, c.file, c.symbol, c.line, c.text, knn.distance AS distance
    FROM knn
    JOIN chunk c ON c.id = knn.chunk_id
    JOIN file f ON f.repo = c.repo AND f.id = c.file
    WHERE NOT ${selfClause}
      AND (${excluded.sql})
      AND (${testClause})
    ORDER BY knn.distance ASC
    LIMIT ?
  `;

  const rows = db.prepare(sql).all(
    selfBlob,
    k,
    opts.repo,
    ...selfParams,
    ...excluded.parameters,
    limit,
  ) as (ChunkHit & {
    distance: number;
  })[];

  return rows;
}
