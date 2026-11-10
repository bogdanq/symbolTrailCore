/** Имена точных символов всех ролей, без чтения полных фактов и их связей. */
import type { IndexDb } from "../open";
import type { DeclarationTarget } from "../types";
import { factBatches } from "./fact-selection";
import { readStatement } from "./statement";

type SymbolName = DeclarationTarget & { name: string };

export function sqlNamesBySymbols(
  db: IndexDb,
  targets: readonly DeclarationTarget[],
): SymbolName[] {
  const addresses = new Map<string, readonly [string, string, string]>();

  for (const target of targets) {
    const address = [target.repo, target.file, target.symbol] as const;
    addresses.set(JSON.stringify(address), address);
  }

  const names = new Map<string, SymbolName>();

  for (const batch of factBatches([...addresses.values()])) {
    const rows = readStatement(
      db,
      `WITH selected(repo, file, symbol) AS (VALUES ${batch.values})
       SELECT f.repo, f.file, f.symbol, f.name
       FROM selected s CROSS JOIN fact f
       WHERE f.repo = s.repo AND f.file = s.file
         AND f.symbol_id = (SELECT id FROM fact_string WHERE value = s.symbol)
       ORDER BY f.id`,
    ).all(...batch.parameters) as SymbolName[];

    for (const row of rows) {
      const key = JSON.stringify([row.repo, row.file, row.symbol]);

      if (!names.has(key)) names.set(key, row);
    }
  }

  return [...names.values()];
}
