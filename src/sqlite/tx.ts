/** Транзакции сохраняют исходную ошибку, в том числе после автоматического отката. */
import type { IndexDb } from "./open";

function rollback(db: IndexDb): void {
  if (db.inTransaction) db.exec("ROLLBACK");
}

function rollbackAfterFailure(db: IndexDb, cause: unknown): never {
  try {
    rollback(db);
  }

  catch (rollbackError) {
    throw Object.assign(
      new Error("Операция и откат транзакции завершились ошибками"),
      {
        cause,
        rollbackError,
      },
    );
  }

  throw cause;
}

/** Сохраняет снимок через await и освобождает его при успехе, ошибке или повторе. */
export async function withReadTransaction<T>(
  db: IndexDb,
  run: () => T | Promise<T>,
): Promise<T> {
  db.exec("BEGIN");
  let result: T;

  try {
    result = await run();
  }

  catch (cause) {
    rollbackAfterFailure(db, cause);
  }

  rollback(db);

  return result;
}

export function withImmediate(db: IndexDb, run: () => void): void {
  db.exec("BEGIN IMMEDIATE");

  try {
    run();
    db.exec("COMMIT");
  }

  catch (cause) {
    rollbackAfterFailure(db, cause);
  }
}

/** Удерживает транзакцию полной публикации между подготовленными записями репозиториев. */
export async function withImmediateAsync<T>(
  db: IndexDb,
  run: () => T | Promise<T>,
): Promise<T> {
  db.exec("BEGIN IMMEDIATE");

  try {
    const result = await run();
    db.exec("COMMIT");

    return result;
  }

  catch (cause) {
    rollbackAfterFailure(db, cause);
  }
}
