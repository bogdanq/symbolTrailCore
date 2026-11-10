/** Владение соединением записи и удаление репозиториев вне выбранного индекса. */
import { bindIndexDb, clearIndexDb } from "../../../cli/shutdown.ts";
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

export function openIndexDb(dbPath: string) {
  const db = openIndex(dbPath);

  bindIndexDb(db);

  return db;
}

export function closeIndexDb(db: { close: () => void }) {
  clearIndexDb();
  db.close();
}

export function pruneUnselectedRepos(db: IndexDb, indexed: RootInput[]): void {
  const removed = removeUnselectedRepos(db, indexed.map(snapshotName));

  if (removed.length > 0) logEvent(`removed repos: ${removed.join(", ")}`);
}
