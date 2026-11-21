/** Подготовленные чтения принадлежат соединению; результаты здесь не хранятся. */
import type { Statement } from "better-sqlite3";
import type { IndexDb } from "../open";

const MAX_STATEMENTS = 128;
const statements = new WeakMap<IndexDb, Map<string, Statement>>();

export function readStatement(db: IndexDb, sql: string): Statement {
  let cache = statements.get(db);

  if (!cache) {
    cache = new Map();
    statements.set(db, cache);
  }

  const existing = cache.get(sql);

  if (existing) return existing;

  const statement = db.prepare(sql);

  const oldest = cache.keys().next().value;

  if (cache.size >= MAX_STATEMENTS && oldest !== undefined)
    cache.delete(oldest);

  cache.set(sql, statement);

  return statement;
}
