/** Общая сборка SQL-результатов с согласованными карточками библиотек. */
import type { IndexDb } from "../open";
import type { StoredDecl } from "../types";
import type { FactSqlRow } from "./fact-row";
import { createFactDecoder } from "./fact-libraries";

export function declarationsFromRows(
  db: IndexDb,
  rows: readonly FactSqlRow[],
  repoOf: (repo: string) => string | undefined = (repo) => repo,
): StoredDecl[] {
  const decode = createFactDecoder(db, rows);

  return rows.map((row) => {
    const repo = repoOf(row.repo);

    return {
      file: row.file,
      fact: decode(row),
      ...(repo != null ? { repo } : {}),
    };
  });
}
