/** Пакетные адресные чтения без обхода всей таблицы фактов. */
import type { IndexDb } from "../open";
import type { FactRelation, FactTarget, RelatedFacts } from "../types";
import type { FactSqlRow } from "./fact-row";
import { relatedFactsQuery } from "./related-facts-query";
import { targetKey, requireTargetGroup } from "./target-groups";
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
    grouped.set(targetKey(target.repo, target.symbol), {
      target,
      origin: [],
      binding: [],
      initializedBy: [],
      overrides: [],
    });
  }

  const unique = [...grouped.values()];

  const addresses = unique.map(
    ({ target }) => [target.repo, target.symbol] as const,
  );

  for (const batch of factBatches(addresses)) {
    const sql = relatedFactsQuery(batch.values);

    const rows = readStatement(db, sql).all(
      ...batch.parameters,
    ) as RelatedRow[];

    const decode = createFactDecoder(db, rows);

    for (const row of rows) {
      const group = requireTargetGroup(
        grouped,
        row.target_repo,
        row.target_symbol,
      );

      group[row.relation].push({
        file: row.file,
        fact: decode(row),
        ...(publishRepo ? { repo: row.repo } : {}),
      });
    }
  }

  return unique;
}
