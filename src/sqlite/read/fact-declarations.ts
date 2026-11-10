/** Пакетные адресные чтения объявлений. */
import type { IndexDb } from "../open";
import type {
  DeclarationTarget,
  FactFile,
  FactTarget,
  StoredDecl,
} from "../types";
import { declarationsFromRows } from "./fact-results";
import { selectedFactRows } from "./fact-selection";

export {
  sqlNamedDeclarations,
  sqlNamedDeclarationCounts,
} from "./named-declarations";

export function sqlFileDeclarations(
  db: IndexDb,
  files: readonly FactFile[],
): StoredDecl[] {
  const rows = Array.from(
    selectedFactRows(
      db,
      files.map((file) => [file.repo, file.file]),
      "repo, file",
      "s.repo = f.repo AND s.file = f.file AND f.role = 'decl'",
    ),
  );

  return declarationsFromRows(db, rows);
}

export function sqlBindingDeclarations(
  db: IndexDb,
  files: readonly FactFile[],
): StoredDecl[] {
  const rows = Array.from(
    selectedFactRows(
      db,
      files.map((file) => [file.repo, file.file]),
      "repo, file",
      `s.repo = f.repo AND s.file = f.file
       AND f.role = 'decl' AND f.decl_kind IN ('variable', 'parameter')`,
    ),
  );

  return declarationsFromRows(db, rows);
}

export function sqlDeclarations(
  db: IndexDb,
  targets: readonly DeclarationTarget[],
): StoredDecl[] {
  const rows = Array.from(
    selectedFactRows(
      db,
      targets.map((target) => [target.repo, target.file, target.symbol]),
      "repo, file, symbol",
      `s.repo = f.repo AND s.file = f.file
       AND f.symbol_id = (SELECT id FROM fact_string WHERE value = s.symbol)
       AND f.role = 'decl'`,
    ),
  );

  return declarationsFromRows(db, rows);
}

export function sqlCallableDeclsBySymbols(
  db: IndexDb,
  targets: readonly FactTarget[],
): StoredDecl[] {
  const rows = [
    ...selectedFactRows(
      db,
      targets.map((target) => [target.repo, target.symbol]),
      "repo, symbol",
      `s.repo = f.repo
       AND f.symbol_id = (SELECT id FROM fact_string WHERE value = s.symbol)
       AND f.role = 'decl' AND f.decl_kind IN ('function', 'class', 'method')`,
    ),
  ];

  return declarationsFromRows(
    db,
    rows.sort((a, b) => a.id - b.id),
  );
}
