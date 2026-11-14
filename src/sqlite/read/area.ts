/** Объявления, входящие вызовы и история области без загрузки всего repo. */
import type { SqlScope, StoredDecl } from "../types";
import { FACT_COLUMNS, FACT_JOINS, type FactSqlRow } from "./fact-row";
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
    WITH area_files(id) AS (
      SELECT id FROM fact_file WHERE repo = ? AND file = ?
      UNION ALL
      SELECT id FROM fact_file WHERE repo = ? AND file >= ? AND file < ?
    ), origin_files(id) AS (
      SELECT id FROM fact_string WHERE value = ?
      UNION ALL
      SELECT id FROM fact_string WHERE value >= ? AND value < ?
    )
    SELECT ${FACT_COLUMNS}
    FROM area_files selected
    CROSS JOIN fact_data hit INDEXED BY fact_file_line
    JOIN fact f ON f.id = hit.id ${FACT_JOINS}
    WHERE hit.repo = ? AND hit.file_id = selected.id AND hit.role = 'decl'
    UNION ALL
    SELECT ${FACT_COLUMNS}
    FROM origin_files selected
    CROSS JOIN fact_data hit INDEXED BY fact_origin_file
    JOIN fact f ON f.id = hit.id ${FACT_JOINS}
    WHERE hit.origin_file_id = selected.id AND hit.origin_file_id IS NOT NULL
      AND hit.repo = ? AND hit.role = 'call'
    ORDER BY file, id
  `,
  ).all(
    sql.repo,
    bounds[0],
    sql.repo,
    bounds[1],
    bounds[2],
    ...bounds,
    sql.repo,
    sql.repo,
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
