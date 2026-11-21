import type { IndexDb } from "../../open";
import type { ChunkHit } from "../chunk-types";

const MAX_KNN_K = 4096;

function allowKey(repo: string, file: string): string {
  return `${repo}\0${file}`;
}

/** Точный поиск внутри разрешённого набора без потерь от постфильтрации. */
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

/** Ограниченный KNN; неполный результат дополняется точным поиском по области. */
export function knnInRepo(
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
