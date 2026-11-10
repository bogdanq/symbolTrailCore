/** Одна транзакция BEGIN IMMEDIATE. Ошибка откатывает и пробрасывается. */
import type { IndexDb } from "./open";

/** Keep a read snapshot across awaits and release it even on error or retry. */
export async function withReadTransaction<T>(
  db: IndexDb,
  run: () => T | Promise<T>,
): Promise<T> {
  db.exec("BEGIN");

  try {
    return await run();
  }

  finally {
    db.exec("ROLLBACK");
  }
}

export function withImmediate(db: IndexDb, run: () => void): void {
  db.exec("BEGIN IMMEDIATE");

  try {
    run();
    db.exec("COMMIT");
  }

  catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
