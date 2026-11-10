/** Открытие index.sqlite и кэш readRepo по (path, repo). */
import * as fs from "fs";
import * as path from "path";
import Database from "better-sqlite3";
import { applySchema } from "./schema";
import type { RepoSnapshot } from "./types";
import { loadSqliteVec, prepareVectorStorage } from "./vec";

/** Синхронный handle better-sqlite3 с необязательным расширением sqlite-vec. */
export type IndexDb = Database.Database;

const dbPaths = new WeakMap<IndexDb, string>();
const readCache = new Map<string, RepoSnapshot>();

function rememberPath(db: IndexDb, filePath: string): void {
  dbPaths.set(db, path.resolve(filePath));
}

/** Бросает до транзакции, если базу открыли не через openIndex. */
export function assertOpenPath(db: IndexDb, repoName: string): void {
  cacheKey(db, repoName);
}

function cacheKey(db: IndexDb, repo: string): string {
  const filePath = dbPaths.get(db);

  if (!filePath) throw new Error("index db opened without a path");

  return `${filePath}\0${repo}`;
}

export function cachedRepo(
  db: IndexDb,
  repoName: string,
): RepoSnapshot | undefined {
  return readCache.get(cacheKey(db, repoName));
}

export function rememberRepo(
  db: IndexDb,
  repoName: string,
  snap: RepoSnapshot,
): void {
  readCache.set(cacheKey(db, repoName), snap);
}

export function forgetRepo(db: IndexDb, repoName: string): void {
  readCache.delete(cacheKey(db, repoName));
}

function applyWriterPragmas(db: IndexDb): void {
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 60000");
}

function applyReaderPragmas(db: IndexDb): void {
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 60000");
}

/** Нет основного файла — пустой или чужой `-wal`/`-shm` дают SQLITE_IOERR_SHORT_READ. */
function dropSidecarsIfMissing(filePath: string): void {
  if (fs.existsSync(filePath)) return;

  fs.rmSync(`${filePath}-wal`, { force: true });
  fs.rmSync(`${filePath}-shm`, { force: true });
}

/** Создаёт новую базу или открывает текущую схему. */
export function openIndex(filePath: string): IndexDb {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  dropSidecarsIfMissing(filePath);
  const db = new Database(filePath);

  try {
    loadSqliteVec(db);
    applyWriterPragmas(db);
    applySchema(db);
    const restored = prepareVectorStorage(db);

    rememberPath(db, filePath);

    for (const repo of restored) forgetRepo(db, repo);

    return db;
  }

  catch (cause) {
    db.close();

    throw cause;
  }
}

/** Без миграции. Версию сверяет вызывающий. readonly + файл должен существовать. */
export function openIndexRead(filePath: string): IndexDb {
  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`unable to open database file: ${resolved}`);
  }

  const db = new Database(resolved, { readonly: true, fileMustExist: true });
  loadSqliteVec(db);
  applyReaderPragmas(db);
  rememberPath(db, resolved);

  return db;
}
