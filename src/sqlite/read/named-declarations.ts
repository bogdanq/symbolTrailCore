/** Адресные выборки объявлений по имени и компактные счётчики совпадений. */
import type { IndexDb } from "../open";
import type { FactFile, StoredDecl } from "../types";
import { declarationsFromRows } from "./fact-results";
import { factBatches, selectedFactRows } from "./fact-selection";
import { readStatement } from "./statement";

export function sqlNamedDeclarations(
  db: IndexDb,
  targets: readonly (FactFile & { name: string })[],
): StoredDecl[] {
  const rows = Array.from(
    selectedFactRows(
      db,
      targets.map((target) => [target.repo, target.file, target.name]),
      "repo, file, name",
      "s.repo = f.repo AND s.file = f.file AND s.name = f.name AND f.role = 'decl'",
    ),
  );

  return declarationsFromRows(db, rows);
}

export function sqlNamedDeclarationCounts(
  db: IndexDb,
  targets: readonly (FactFile & { name: string })[],
): (FactFile & { name: string; n: number })[] {
  const counts: (FactFile & { name: string; n: number })[] = [];

  for (const batch of factBatches(
    targets.map((target) => [target.repo, target.file, target.name]),
  )) {
    const rows = readStatement(
      db,
      `
      WITH names(repo, file, name) AS (VALUES ${batch.values})
      SELECT f.repo, f.file, f.name, COUNT(*) AS n
      FROM names s CROSS JOIN fact f
      WHERE s.repo = f.repo AND s.file = f.file AND s.name = f.name AND f.role = 'decl'
      GROUP BY f.repo, f.file, f.name
    `,
    ).all(...batch.parameters) as (FactFile & { name: string; n: number })[];

    counts.push(...rows);
  }

  return counts;
}
