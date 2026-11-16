/** Запросы чанков и журнала векторов; id не теряют точность. */
import type { IndexDb } from "../../open";

export function prepareChunkWriters(db: IndexDb) {
  return {
    deleteChunks: db.prepare("DELETE FROM chunk WHERE repo = ? AND file = ?"),
    insertChunk: db
      .prepare(
        `INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .safeIntegers(),
    insertChunkVec: db.prepare(
      `INSERT OR REPLACE INTO chunk_vec_pending (chunk_id, embedding, repo) VALUES (?, ?, ?)`,
    ),
  };
}

export function prepareVectorWriters(db: IndexDb) {
  return {
    chunkIds: db
      .prepare<
        [string],
        {
          id: bigint;
          file: string;
          symbol: string | null;
        }
      >("SELECT id, file, symbol FROM chunk WHERE repo = ?")
      .safeIntegers(),
    saveVector: db.prepare(
      "INSERT OR REPLACE INTO chunk_vec_pending (chunk_id, embedding, repo) VALUES (?, ?, ?)",
    ),
  };
}

export const FLUSH_VECTORS_SQL = `
DELETE FROM chunk_vec
WHERE chunk_id IN (SELECT chunk_id FROM chunk_vec_pending);

INSERT INTO chunk_vec (chunk_id, embedding, repo)
SELECT p.chunk_id, p.embedding, p.repo
FROM chunk_vec_pending p
JOIN chunk c ON c.id = p.chunk_id AND c.repo = p.repo
WHERE p.embedding IS NOT NULL;

DELETE FROM chunk_vec_pending;
`;
