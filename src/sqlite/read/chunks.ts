/** Чтение векторных кандидатов; embedding запроса создаёт потребитель. */
import type { IndexDb } from "../open";
import { hasVectorSearch } from "../vec";
import type { ChunkHit } from "./chunk-types";

export type { ChunkHit } from "./chunk-types";

const MAX_KNN_K = 4096;

function allowKey(repo: string, file: string): string {
  return `${repo}\0${file}`;
}

export function countVectorChunksInRepos(db: IndexDb, repos: string[]): number {
  if (repos.length === 0 || !hasVectorSearch(db)) return 0;

  const ph = repos.map(() => "?").join(", ");

  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM chunk_vec WHERE repo IN (${ph})`)
    .get(...repos) as { n: number };

  return row.n;
}

/** Exact cosine inside the allowed scope; no vec0 KNN ceiling or post-filter loss. */
function scopedVectorHits(
  db: IndexDb,
  repo: string,
  qBlob: Buffer,
  limit: number,
  allow: Set<string>,
  testClause: string,
): ChunkHit[] {
  const prefix = `${repo}\0`;
  const files: string[] = [];

  for (const key of allow) {
    if (key.startsWith(prefix)) files.push(key.slice(prefix.length));
  }

  const sql = `
    SELECT c.repo, c.file, c.symbol, c.line, c.text,
           vec_distance_cosine(v.embedding, ?) AS distance
    FROM chunk c
    JOIN chunk_vec v ON v.chunk_id = c.id
    JOIN file f ON f.repo = c.repo AND f.id = c.file
    WHERE c.repo = ?
      AND c.file IN (SELECT value FROM json_each(?))
      AND (${testClause})
    ORDER BY distance ASC, c.file ASC, c.line ASC
    LIMIT ?
  `;

  return db.prepare(sql).all(
    qBlob,
    repo,
    JSON.stringify(files),
    limit,
  ) as ChunkHit[];
}

/** Bounded KNN fast path; complete or underfilled selections use scoped cosine. */
function knnInRepo(
  db: IndexDb,
  repo: string,
  qBlob: Buffer,
  limit: number,
  allow: Set<string>,
  testClause: string,
): ChunkHit[] {
  if (limit <= 0) return [];

  const k = Math.min(limit, MAX_KNN_K);

  if (limit > k) {
    return scopedVectorHits(
      db,
      repo,
      qBlob,
      limit,
      allow,
      testClause,
    );
  }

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
    WHERE (${testClause})
    ORDER BY knn.distance ASC
  `;

  const rows = db.prepare(sql).all(
    qBlob,
    k,
    repo,
  ) as ChunkHit[];

  const kept = rows.filter((r) => allow.has(allowKey(r.repo, r.file)));

  if (kept.length < k) {
    return scopedVectorHits(
      db,
      repo,
      qBlob,
      limit,
      allow,
      testClause,
    );
  }

  return kept;
}

export function readVectorChunks(
  db: IndexDb,
  repos: string[],
  qBlob: Buffer,
  k: number,
  allowList: { repo: string; file: string }[],
  includeTest: boolean,
): ChunkHit[] {
  if (!hasVectorSearch(db)) return [];

  const allow = new Set(allowList.map((row) => allowKey(row.repo, row.file)));
  const testClause = includeTest ? "1" : "f.tag IS NULL";
  const out: ChunkHit[] = [];

  for (const repo of repos) {
    out.push(
      ...knnInRepo(
        db,
        repo,
        qBlob,
        k,
        allow,
        testClause,
      ),
    );
  }

  out.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

  return out;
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

  let excludeSql = "1";
  const excludeParams: (string | number)[] = [];

  if (opts.exclude.length > 0) {
    excludeSql = `NOT ((c.file, c.line) IN (${opts.exclude.map(() => "(?, ?)").join(", ")}))`;

    for (const e of opts.exclude) excludeParams.push(e.file, e.line);
  }

  const limit = opts.limit ?? 10;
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
      AND (${excludeSql})
      AND (${testClause})
    ORDER BY knn.distance ASC
    LIMIT ?
  `;

  const rows = db.prepare(sql).all(
    selfBlob,
    k,
    opts.repo,
    ...selfParams,
    ...excludeParams,
    limit,
  ) as (ChunkHit & {
    distance: number;
  })[];

  return rows;
}
