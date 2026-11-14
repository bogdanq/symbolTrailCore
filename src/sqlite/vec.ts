/** Необязательное расширение и отложенные изменения векторного индекса. */
import { createRequire } from "node:module";
import type { IndexDb } from "./open";
import { withImmediate } from "./tx";
import { publishIndex } from "./publication";
import { EMBEDDING_DIMENSIONS } from "./vector-codec";

// @ts-ignore — файл исполняется как ESM через tsx.
const require = createRequire(import.meta.url);
const enabled = new WeakSet<IndexDb>();
let warned = false;

export function loadSqliteVec(db: IndexDb): void {
  try {
    const extension = require("sqlite-vec") as { load(db: IndexDb): void };
    extension.load(db);
    enabled.add(db);
  }

  catch (error) {
    if (warned) return;

    warned = true;

    const reason =
      error instanceof Error
        ? (error.message.split("\n")[0] ?? error.name)
        : String(error);

    console.warn(
      `sqlite-vec недоступен: индексирование продолжится без векторного поиска. ${reason}`,
    );
  }
}

function tableExists(db: IndexDb, name: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) != null
  );
}

/** Незавершённые изменения скрывают старые векторы до синхронизации. */
export function hasVectorSearch(db: IndexDb): boolean {
  if (!enabled.has(db) || !tableExists(db, "chunk_vec")) return false;

  if (!tableExists(db, "chunk_vec_pending")) return true;

  return db.prepare("SELECT 1 FROM chunk_vec_pending LIMIT 1").get() == null;
}

/** Вызывается в транзакции: удаление и замена векторов сохраняют id чанков. */
export function flushVectorChanges(db: IndexDb): string[] {
  if (!enabled.has(db)) return [];

  const rows = db
    .prepare("SELECT DISTINCT repo FROM chunk_vec_pending")
    .all() as {
    repo: string;
  }[];

  if (rows.length === 0) return [];

  db.exec(`
    DELETE FROM chunk_vec
    WHERE chunk_id IN (SELECT chunk_id FROM chunk_vec_pending);

    INSERT INTO chunk_vec (chunk_id, embedding, repo)
    SELECT p.chunk_id, p.embedding, p.repo
    FROM chunk_vec_pending p
    JOIN chunk c ON c.id = p.chunk_id AND c.repo = p.repo
    WHERE p.embedding IS NOT NULL;

    DELETE FROM chunk_vec_pending;
  `);

  return rows.map((row) => row.repo);
}

/** После установки расширения создаёт индекс и применяет накопленные изменения. */
export function prepareVectorStorage(db: IndexDb): string[] {
  if (!enabled.has(db)) return [];

  let repos: string[] = [];

  withImmediate(db, () => {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS chunk_vec USING vec0(
        chunk_id integer primary key,
        embedding float[${EMBEDDING_DIMENSIONS}] distance_metric=cosine,
        repo text partition key
      );
    `);

    repos = flushVectorChanges(db);

    if (repos.length > 0) publishIndex(db);
  });

  return repos;
}
