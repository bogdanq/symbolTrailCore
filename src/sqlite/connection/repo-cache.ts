/** Кэш снимков разделяется соединениями одной базы и сбрасывается после записи. */
import * as path from "node:path";
import type { IndexDb } from "../open";
import type { RepoSnapshot } from "../types";

type RepoCache = Map<string, RepoSnapshot>;

const connectionCaches = new WeakMap<IndexDb, RepoCache>();
const fileCaches = new Map<string, RepoCache>();

export function rememberPath(db: IndexDb, filePath: string): void {
  if (filePath === ":memory:" || filePath === "") {
    connectionCaches.set(db, new Map());

    return;
  }

  const resolved = path.resolve(filePath);
  const cache = fileCaches.get(resolved) ?? new Map<string, RepoSnapshot>();
  fileCaches.set(resolved, cache);
  connectionCaches.set(db, cache);
}

function repoCache(db: IndexDb): RepoCache {
  const cache = connectionCaches.get(db);

  if (!cache) throw new Error("index db opened without a path");

  return cache;
}

/** Незавершённая полная запись не помещает новые снимки в общий кэш читателей. */
export function isolateRepoCache(db: IndexDb): () => void {
  const previous = repoCache(db);
  connectionCaches.set(db, new Map());

  return () => {
    connectionCaches.set(db, previous);
  };
}

/** Бросает до транзакции, если базу открыли не через openIndex. */
export function assertOpenPath(db: IndexDb): void {
  repoCache(db);
}

export function cachedRepo(
  db: IndexDb,
  repoName: string,
): RepoSnapshot | undefined {
  return repoCache(db).get(repoName);
}

export function rememberRepo(
  db: IndexDb,
  repoName: string,
  snapshot: RepoSnapshot,
): void {
  repoCache(db).set(repoName, snapshot);
}

export function forgetRepo(db: IndexDb, repoName: string): void {
  repoCache(db).delete(repoName);
}
