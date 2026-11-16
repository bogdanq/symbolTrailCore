/** Настройки синхронных соединений; читатель не меняет режим журнала. */
import type { IndexDb } from "../open";

const BUSY_TIMEOUT_MS = 60_000;

export function applyConnectionPragmas(db: IndexDb, writable: boolean): void {
  db.pragma("foreign_keys = ON");

  if (writable) {
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
  }

  db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
}
