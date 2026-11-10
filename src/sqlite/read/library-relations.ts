/** Обратные ссылки на точную карточку библиотеки в выбранных снимках. */
import type { LibCard } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import type { StoredDecl } from "../types";
import {
  libraryIdentityMatch,
  libraryIdentityParameters,
} from "../library-card";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { declarationsFromRows } from "./fact-results";
import { readStatement } from "./statement";

export function sqlFactsByLibrary(
  db: IndexDb,
  card: LibCard,
  repositories: readonly string[],
): StoredDecl[] {
  if (repositories.length === 0) return [];

  const rows = readStatement(
    db,
    `${FACT_SELECT}
       WHERE f.repo IN (SELECT value FROM json_each(?))
         AND l.repo = f.repo AND ${libraryIdentityMatch("l")}
         AND (f.role IN ('call', 'ref', 'type')
           OR (f.role = 'decl' AND d.import_source IS NOT NULL))
       ORDER BY f.id`,
  ).all(
    JSON.stringify(repositories),
    ...libraryIdentityParameters(card),
  ) as FactSqlRow[];

  return declarationsFromRows(db, rows);
}
