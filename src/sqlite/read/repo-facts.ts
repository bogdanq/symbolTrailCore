/** Все факты репозитория читаются одним курсором в файловом порядке. */
import type { SqlScope, StoredDecl } from "../types";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { createFactDecoder } from "./fact-libraries";
import { withLibraryCatalogRead } from "./library-catalog";
import { factRowBatches } from "./row-batches";
import { readStatement } from "./statement";

export function sqlFactsOfRepo(sql: SqlScope): StoredDecl[] {
  return withLibraryCatalogRead(() => {
    const rows = readStatement(
      sql.db,
      `${FACT_SELECT} WHERE f.repo = ? ORDER BY f.file, f.id`,
    ).iterate(sql.repo) as Iterable<FactSqlRow>;

    const result: StoredDecl[] = [];

    for (const batch of factRowBatches(rows)) {
      const decode = createFactDecoder(sql.db, batch);

      for (const row of batch) {
        result.push({ file: row.file, fact: decode(row) });
      }
    }

    return result;
  });
}
