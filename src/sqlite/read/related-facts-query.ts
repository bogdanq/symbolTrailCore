import type { FactRelation } from "../types";
import { FACT_COLUMNS, FACT_JOINS } from "./fact-row";

export function relatedFactsQuery(values: string): string {
  const branch = (relation: FactRelation, join: string, where: string) => `
      SELECT t.repo AS target_repo, t.symbol AS target_symbol,
             '${relation}' AS relation, ${FACT_COLUMNS}
      FROM targets t CROSS JOIN fact_data hit ${relation === "binding" ? "INDEXED BY fact_binding" : ""}
      JOIN fact f ON f.id = hit.id ${FACT_JOINS}
      WHERE ${join} AND ${where}`;

  return `WITH targets(repo, symbol) AS (VALUES ${values})
      ${branch(
        "origin",
        "hit.origin_home = t.repo AND hit.origin_symbol_id = (SELECT id FROM fact_string WHERE value = t.symbol)",
        "(hit.role IN ('call', 'ref', 'type') OR (hit.role = 'decl' AND d.import_source IS NOT NULL)) AND hit.origin_symbol_id IS NOT NULL",
      )}
      UNION ALL
      ${branch(
        "binding",
        "COALESCE(hit.binding_repo, hit.repo) = t.repo AND hit.binding_symbol_id = (SELECT id FROM fact_string WHERE value = t.symbol)",
        "hit.role IN ('call', 'ref', 'type') AND hit.binding_symbol_id IS NOT NULL",
      )}
      UNION ALL
      ${branch(
        "overrides",
        "hit.repo = t.repo AND hit.overrides_id = (SELECT id FROM fact_string WHERE value = t.symbol)",
        "hit.role = 'decl' AND hit.overrides_id IS NOT NULL",
      )}
      ORDER BY id`;
}
