/** Фактический SQL нужен, чтобы план проверял очистку публичной записи. */
import type { IndexDb } from "../store.ts";

type LibraryCleanup = { sql: string; parameters: unknown[] };

export function observeLibraryCleanup(
  db: IndexDb,
  write: () => void,
): LibraryCleanup[] {
  const originalPrepare = db.prepare;
  const prepare = db.prepare.bind(db);
  const cleanups: LibraryCleanup[] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    if (sql.startsWith("DELETE FROM lib WHERE")) {
      const run = statement.run.bind(statement);

      statement.run = (...parameters: unknown[]) => {
        cleanups.push({ sql, parameters });

        return run(...parameters);
      };
    }

    return statement;
  }) as typeof db.prepare;

  try {
    write();

    return cleanups;
  }

  finally {
    db.prepare = originalPrepare;
  }
}
