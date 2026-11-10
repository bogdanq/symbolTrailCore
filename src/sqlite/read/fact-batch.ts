/** Пакетные адресные чтения без обхода всей таблицы фактов. */
import type { IndexDb } from "../open";
import type { FactRelation, FactTarget, RelatedFacts } from "../types";
import { FACT_COLUMNS, FACT_JOINS, type FactSqlRow } from "./fact-row";
import { createFactDecoder } from "./fact-libraries";
import { readStatement } from "./statement";
import { factBatches } from "./fact-selection";

export {
  sqlBindingDeclarations,
  sqlFileDeclarations,
  sqlDeclarations,
  sqlNamedDeclarations,
  sqlNamedDeclarationCounts,
  sqlCallableDeclsBySymbols,
} from "./fact-declarations";

type RelatedRow = FactSqlRow & {
  target_repo: string;
  target_symbol: string;
  relation: FactRelation;
};

export function sqlRelatedFacts(
  db: IndexDb,
  targets: readonly FactTarget[],
  publishRepo: boolean,
): RelatedFacts[] {
  const grouped = new Map<string, RelatedFacts>();

  for (const target of targets) {
    grouped.set(JSON.stringify([target.repo, target.symbol]), {
      target,
      origin: [],
      binding: [],
      overrides: [],
    });
  }

  const unique = [...grouped.values()];

  const addresses = unique.map(
    ({ target }) => [target.repo, target.symbol] as const,
  );

  for (const batch of factBatches(addresses)) {
    const branch = (relation: FactRelation, join: string, where: string) => `
      SELECT t.repo AS target_repo, t.symbol AS target_symbol,
             '${relation}' AS relation, ${FACT_COLUMNS}
      FROM targets t CROSS JOIN fact_data hit ${relation === "binding" ? "INDEXED BY fact_binding" : ""}
      JOIN fact f ON f.id = hit.id ${FACT_JOINS}
      WHERE ${join} AND ${where}`;

    const sql = `WITH targets(repo, symbol) AS (VALUES ${batch.values})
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

    const rows = readStatement(db, sql).all(
      ...batch.parameters,
    ) as RelatedRow[];

    const decode = createFactDecoder(db, rows);

    for (const row of rows) {
      const group = grouped.get(
        JSON.stringify([row.target_repo, row.target_symbol]),
      )!;

      group[row.relation].push({
        file: row.file,
        fact: decode(row),
        ...(publishRepo ? { repo: row.repo } : {}),
      });
    }
  }

  return unique;
}
