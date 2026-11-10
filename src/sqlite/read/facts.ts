/** Indexed fact slices used by graph consumers. */
import type { Fact } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import type { StoredDecl, SqlScope } from "../types";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { createFactDecoder } from "./fact-libraries";
import { declarationsFromRows } from "./fact-results";
import { readStatement } from "./statement";

export { sqlTypeMemberDecls, sqlTypePassThroughParents } from "./type-facts.ts";

function sqlFactsByTarget(
  db: IndexDb,
  home: string,
  symbol: string,
  target: "origin" | "binding",
  graphRepoOfSite?: (repo: string) => string | undefined,
): StoredDecl[] {
  const where =
    target === "binding"
      ? "COALESCE(f.binding_repo, f.repo) = ? AND f.binding_symbol_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role IN ('call', 'ref', 'type')"
      : "f.origin_home = ? AND f.origin_symbol_id = (SELECT id FROM fact_string WHERE value = ?) AND (f.role IN ('call', 'ref', 'type') OR (f.role = 'decl' AND d.import_source IS NOT NULL))";

  const rows = readStatement(
    db,
    `${FACT_SELECT}
       WHERE ${where}
       ORDER BY f.id`,
  ).all(home, symbol) as FactSqlRow[];

  return declarationsFromRows(
    db,
    rows,
    (repo) => (graphRepoOfSite ? graphRepoOfSite(repo) : repo) || undefined,
  );
}

export function sqlFactsByOrigin(
  db: IndexDb,
  home: string,
  symbol: string,
  graphRepoOfSite?: (repo: string) => string | undefined,
): StoredDecl[] {
  return sqlFactsByTarget(
    db,
    home,
    symbol,
    "origin",
    graphRepoOfSite,
  );
}

export function sqlFactsByBinding(
  db: IndexDb,
  home: string,
  symbol: string,
  graphRepoOfSite?: (repo: string) => string | undefined,
): StoredDecl[] {
  return sqlFactsByTarget(
    db,
    home,
    symbol,
    "binding",
    graphRepoOfSite,
  );
}

export function sqlFactsByOverrides(
  db: IndexDb,
  symbol: string,
  ofRepo: string | undefined,
  multiRepo: boolean,
): StoredDecl[] {
  const rows = ofRepo
    ? (readStatement(
        db,
        `${FACT_SELECT}
             WHERE f.overrides_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role = 'decl' AND f.repo = ?
             ORDER BY f.id`,
      ).all(symbol, ofRepo) as FactSqlRow[])
    : (readStatement(
        db,
        `${FACT_SELECT}
             WHERE f.overrides_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role = 'decl'
             ORDER BY f.id`,
      ).all(symbol) as FactSqlRow[]);

  return declarationsFromRows(
    db,
    rows,
    (repo) => (multiRepo || ofRepo ? repo || undefined : undefined),
  );
}

export function sqlFactsByName(
  sql: SqlScope,
  name: string,
  fileId?: string,
): StoredDecl[] {
  const rows = fileId
    ? (readStatement(
        sql.db,
        `${FACT_SELECT}
             WHERE f.repo = ? AND f.name = ? AND f.file = ?
             ORDER BY f.id`,
      ).all(
        sql.repo,
        name,
        fileId,
      ) as FactSqlRow[])
    : (readStatement(
        sql.db,
        `${FACT_SELECT}
             WHERE f.repo = ? AND f.name = ?
             ORDER BY f.id`,
      ).all(sql.repo, name) as FactSqlRow[]);

  return declarationsFromRows(
    sql.db,
    rows,
    (repo) => repo || undefined,
  );
}

export function sqlFactsByParent(sql: SqlScope, parent: string): StoredDecl[] {
  const rows = readStatement(
    sql.db,
    `${FACT_SELECT}
       WHERE f.repo = ? AND f.parent_id = (SELECT id FROM fact_string WHERE value = ?)
         AND f.role IN ('call', 'ref', 'type')
       ORDER BY f.id`,
  ).all(sql.repo, parent) as FactSqlRow[];

  return declarationsFromRows(
    sql.db,
    rows,
    (repo) => repo || undefined,
  );
}

export function sqlFactsOfFile(sql: SqlScope, fileId: string): Fact[] {
  const rows = readStatement(
    sql.db,
    `${FACT_SELECT}
       WHERE f.repo = ? AND f.file = ?
       ORDER BY f.id`,
  ).all(sql.repo, fileId) as FactSqlRow[];

  return rows.map(createFactDecoder(sql.db, rows));
}

export function sqlDeclBySymbol(
  sql: SqlScope,
  fileId: string,
  symbol: string,
): Fact | undefined {
  const row = readStatement(
    sql.db,
    `${FACT_SELECT}
       WHERE f.repo = ? AND f.file = ? AND f.symbol_id = (SELECT id FROM fact_string WHERE value = ?) AND f.role = 'decl'
       LIMIT 1`,
  ).get(
    sql.repo,
    fileId,
    symbol,
  ) as FactSqlRow | undefined;

  return row ? createFactDecoder(sql.db, [row])(row) : undefined;
}

export function sqlNameBySymbol(
  sql: SqlScope,
  fileId: string,
  symbol: string,
): string | undefined {
  const row = readStatement(
    sql.db,
    `SELECT name FROM fact
       WHERE repo = ? AND file = ? AND symbol = ?
       LIMIT 1`,
  ).get(
    sql.repo,
    fileId,
    symbol,
  ) as { name: string } | undefined;

  return row?.name;
}
