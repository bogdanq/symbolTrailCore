/** Объявления, входящие вызовы и история области без загрузки всего repo. */
import type { SqlScope, StoredDecl } from "../types";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { declarationsFromRows } from "./fact-results";
import { readStatement } from "./statement";

function prefixBounds(prefix: string): [string, string, string] {
  return [prefix, `${prefix}/`, `${prefix}0`];
}

export function sqlAreaFacts(sql: SqlScope, prefix: string): StoredDecl[] {
  const bounds = prefixBounds(prefix);

  const rows = readStatement(
    sql.db,
    `
    ${FACT_SELECT}
    WHERE f.repo = ? AND f.role = 'decl'
      AND (f.file = ? OR (f.file >= ? AND f.file < ?))
    UNION ALL
    ${FACT_SELECT}
    WHERE f.repo = ? AND f.role = 'call'
      AND (f.origin_file = ? OR (f.origin_file >= ? AND f.origin_file < ?))
    ORDER BY file, id
  `,
  ).all(
    sql.repo,
    ...bounds,
    sql.repo,
    ...bounds,
  ) as FactSqlRow[];

  return declarationsFromRows(
    sql.db,
    rows,
    () => undefined,
  );
}

export function sqlAreaBlameCounts(
  sql: SqlScope,
  prefix: string,
): Map<string, number> {
  const rows = readStatement(
    sql.db,
    `
    SELECT file, COUNT(DISTINCT sha) AS n FROM blame
    WHERE repo = ? AND (file = ? OR (file >= ? AND file < ?))
      AND end >= 1 AND start <= ?
    GROUP BY file
  `,
  ).all(
    sql.repo,
    ...prefixBounds(prefix),
    Number.MAX_SAFE_INTEGER,
  ) as {
    file: string;
    n: number;
  }[];

  return new Map(rows.map((row) => [row.file, row.n]));
}
