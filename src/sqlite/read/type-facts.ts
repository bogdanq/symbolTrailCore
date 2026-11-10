/** Члены типа и объявления, передающие выбранный тип в своём контракте. */
import type { IndexDb } from "../open";
import type { FactTarget, StoredDecl } from "../types";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { declarationsFromRows } from "./fact-results";
import { readStatement } from "./statement";
import { sqlTypeParents } from "./type-parents";

/** Объявления членов выбранного типа. */
export function sqlTypeMemberDecls(
  db: IndexDb,
  ofSymbol: string,
  repo: string,
): StoredDecl[] {
  const rows = readStatement(
    db,
    `${FACT_SELECT}
       WHERE f.repo = ? AND f.role = 'decl' AND f.parent_id = (SELECT id FROM fact_string WHERE value = ?) AND f.symbol IS NOT NULL
       ORDER BY f.id`,
  ).all(repo, ofSymbol) as FactSqlRow[];

  return declarationsFromRows(
    db,
    rows,
    (repo) => repo || undefined,
  );
}

/** Адресный поиск использует тот же алгоритм, что и пакетное чтение типов. */
export function sqlTypePassThroughParents(
  db: IndexDb,
  ofSymbol: string,
  ofName: string,
  ofRepo: string,
): FactTarget[] {
  return Array.from(
    sqlTypeParents(db, [{ repo: ofRepo, symbol: ofSymbol, name: ofName }]),
    (row) => ({ repo: row.repo, symbol: row.parent }),
  );
}
