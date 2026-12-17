/** Одно условие связи для отдельного адреса и списка адресов в CTE targets. */
import type { FactRelation } from "../types";
import { FACT_COLUMNS, FACT_JOINS } from "./fact-row";

function conditions(row: "f" | "hit") {
  const repo = row === "f" ? "?" : "t.repo";
  const symbol = row === "f" ? "?" : "t.symbol";
  const id = `(SELECT id FROM fact_string WHERE value = ${symbol})`;
  const usage = `${row}.role IN ('call', 'ref', 'type')`;

  return {
    origin: `${row}.origin_home = ${repo} AND ${row}.origin_symbol_id = ${id}
      AND (${usage} OR (${row}.role = 'decl' AND d.import_source IS NOT NULL))
      AND ${row}.origin_symbol_id IS NOT NULL`,
    binding: `COALESCE(${row}.binding_repo, ${row}.repo) = ${repo}
      AND ${row}.binding_symbol_id = ${id} AND ${usage}
      AND ${row}.binding_symbol_id IS NOT NULL`,
    initializedBy: `COALESCE(${row}.initialized_by_repo, ${row}.repo) = ${repo}
      AND ${row}.initialized_by_id = ${id} AND ${row}.initialized_by_id IS NOT NULL`,
    overrides: `${row}.repo = ${repo} AND ${row}.overrides_id = ${id}
      AND ${row}.role = 'decl' AND ${row}.overrides_id IS NOT NULL`,
  } satisfies Record<FactRelation, string>;
}

export const TARGET_WHERE = conditions("f");

const branches = Object.entries(conditions("hit"))
  .map(
    ([relation, where]) => `
      SELECT t.repo AS target_repo, t.symbol AS target_symbol,
             '${relation}' AS relation, ${FACT_COLUMNS}
      FROM targets t CROSS JOIN fact_data hit ${relation === "binding" ? "INDEXED BY fact_binding" : ""}
      JOIN fact f ON f.id = hit.id ${FACT_JOINS}
      WHERE ${where}`,
  )
  .join("\n      UNION ALL\n");

export function relatedFactsQuery(values: string): string {
  return `WITH targets(repo, symbol) AS (VALUES ${values})
      ${branches}
      ORDER BY id`;
}
