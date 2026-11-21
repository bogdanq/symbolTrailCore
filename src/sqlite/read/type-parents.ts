/** Адреса объявлений, в типовых контрактах которых встречаются выбранные типы. */
import type { IndexDb } from "../open";
import type { FactTarget } from "../types";
import { factBatches } from "./fact-selection";
import { readStatement } from "./statement";

export type TypeTarget = FactTarget & { name: string };

type TypeParentRow = {
  target_repo: string;
  target_symbol: string;
  repo: string;
  parent: string;
};

export function* sqlTypeParents(
  db: IndexDb,
  targets: readonly TypeTarget[],
): Generator<TypeParentRow> {
  const addresses = targets.map(
    (target) => [target.repo, target.symbol, target.name] as const,
  );

  for (const batch of factBatches(addresses)) {
    const rows = readStatement(
      db,
      `
      WITH targets(repo, symbol, name) AS (VALUES ${batch.values}), matches AS (
        SELECT t.repo AS target_repo, t.symbol AS target_symbol, f.repo, f.parent, f.id
        FROM targets t CROSS JOIN fact f
        WHERE f.role = 'type' AND f.parent_id IS NOT NULL
          AND f.origin_home = t.repo
          AND f.origin_symbol_id = (SELECT id FROM fact_string WHERE value = t.symbol)
        UNION ALL
        SELECT t.repo AS target_repo, t.symbol AS target_symbol, f.repo, f.parent, f.id
        FROM targets t CROSS JOIN fact f
        WHERE f.role = 'type' AND f.parent_id IS NOT NULL
          AND f.origin_home = t.repo AND f.name = t.name AND f.origin_symbol_id IS NULL
      )
      SELECT target_repo, target_symbol, repo, parent, MIN(id) AS first_id
      FROM matches GROUP BY target_repo, target_symbol, repo, parent ORDER BY first_id
    `,
    ).all(...batch.parameters) as TypeParentRow[];

    yield* rows;
  }
}
