/** Владение соединением записи и удаление репозиториев вне выбранного индекса. */
import type { WriteLifecycle } from "./write-lifecycle.ts";
import { logEvent } from "../../../cli/log.ts";
import {
  openIndex,
  removeUnselectedRepos,
  type IndexDb,
} from "../../../sqlite/store.ts";
import {
  snapshotName,
  type RootInput,
} from "../../file-graph/repo/repo-index.ts";

export function openIndexDb(dbPath: string, lifecycle?: WriteLifecycle) {
  const db = openIndex(dbPath);

  try {
    lifecycle?.opened?.(db);

    return db;
  }

  catch (error) {
    db.close();

    throw error;
  }
}

export function closeIndexDb(
  db: { close: () => void },
  lifecycle?: WriteLifecycle,
) {
  try {
    db.close();
  }

  finally {
    lifecycle?.closed?.();
  }
}

export function pruneUnselectedRepos(db: IndexDb, indexed: RootInput[]): void {
  const removed = removeUnselectedRepos(db, indexed.map(snapshotName));

  if (removed.length > 0) logEvent(`removed repos: ${removed.join(", ")}`);
}
