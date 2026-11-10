import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { FileExport, ExportRef } from "../src/api/exports/types.ts";
import { readFileRow } from "./files.ts";
import type { PageQuery } from "./page.ts";
import { asInt, SliceNotFound } from "./sql-util.ts";

const BRINGS_NAME = `
  CASE WHEN NOT EXISTS (SELECT 1 FROM edge_specifier WHERE edge_id = e.id)
    OR EXISTS (SELECT 1 FROM edge_specifier WHERE edge_id = e.id AND name = '*')
  THEN b.file = :declFile OR EXISTS (
    SELECT 1 FROM export x
    WHERE x.repo = b.repo AND x.file = b.file AND x.name = :name AND x.decl_file = :declFile
  )
  ELSE EXISTS (SELECT 1 FROM edge_specifier WHERE edge_id = e.id AND name = :name)
  END
`;

const INCOMING = `e.to_file = b.file
  AND ((e.to_repo IS NULL AND e.repo = b.repo) OR e.to_repo = b.repo)`;

const REFS_SQL = `
WITH RECURSIVE
roots(repo, file) AS (
  SELECT repo, id FROM file WHERE repo = :repo AND id = :declFile
  UNION
  SELECT repo, file FROM export WHERE repo = :repo AND decl_file = :declFile AND name = :name
),
barrels(repo, file) AS (
  SELECT repo, file FROM roots
  UNION
  SELECT e.repo, e.from_file FROM barrels b
  JOIN file_edge e ON ${INCOMING}
  WHERE e.kind = 'reexport' AND (${BRINGS_NAME})
),
chosen AS (
  SELECT repo, file, symbol FROM fact
  WHERE repo = :repo AND file = :declFile AND role = 'decl'
    AND (line = :line OR name = :name)
  ORDER BY
    CASE WHEN line = :line AND name = :name AND decl_kind IS NOT 'parameter' THEN 0
      WHEN line = :line THEN 1 ELSE 2 END,
    CASE WHEN decl_kind = 'parameter' THEN 1 ELSE 0 END,
    line, symbol, id
  LIMIT 1
),
imports AS (
  SELECT e.repo, e.from_file AS file,
    COALESCE((SELECT s.line FROM edge_specifier s
      WHERE s.edge_id = e.id AND s.name = :name AND s.line IS NOT NULL
      ORDER BY s.ord DESC LIMIT 1), e.line) AS line,
    'import' AS role
  FROM barrels b JOIN file_edge e ON ${INCOMING}
  WHERE e.kind = 'import' AND (${BRINGS_NAME})
    AND NOT (e.repo = :repo AND e.from_file = :declFile)
),
refs AS (
  SELECT f.repo, f.file, f.line,
    CASE WHEN f.role = 'call' THEN 'call' WHEN f.role = 'type' THEN 'type'
      WHEN f.access = 'write' THEN 'write' ELSE 'read' END AS role
  FROM chosen d JOIN fact f
    ON f.origin_home = d.repo AND f.origin_file = d.file AND f.origin_symbol = d.symbol
  WHERE f.role IN ('call', 'ref', 'type')
  UNION
  SELECT repo, file, line, role FROM imports WHERE line IS NOT NULL
)
`;

type RefArgs = { repo: string; declFile: string; name: string; line: number };

type RefPageArgs = RefArgs & { limit: number; offset: number };

export function readFileExports(
  db: IndexDb,
  repo: string,
  file: string,
  query: PageQuery,
): Page<FileExport> {
  readFileRow(
    db,
    repo,
    file,
  );

  const count = db
    .prepare<[string, string], { n: number }>(
      "SELECT COUNT(*) AS n FROM export WHERE repo = ? AND file = ?",
    )
    .get(repo, file);

  if (!count) throw new Error("count");

  const items = db
    .prepare<[string, string, number, number], FileExport>(
      `
    SELECT name, decl_file AS file, line FROM export
    WHERE repo = ? AND file = ? ORDER BY name LIMIT ? OFFSET ?
  `,
    )
    .all(
      repo,
      file,
      query.pageSize,
      offsetOf(query),
    );

  return {
    items,
    total: asInt(count.n),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function readExportRefs(
  db: IndexDb,
  repo: string,
  file: string,
  name: string,
  query: PageQuery,
): Page<ExportRef> {
  readFileRow(
    db,
    repo,
    file,
  );

  const site = db
    .prepare<[string, string, string], { file: string; line: number }>(
      "SELECT decl_file AS file, line FROM export WHERE repo = ? AND file = ? AND name = ?",
    )
    .get(repo, file, name);

  if (!site) throw new SliceNotFound();

  const args: RefArgs = { repo, declFile: site.file, name, line: site.line };

  const count = db
    .prepare<RefArgs, { n: number }>(
      `${REFS_SQL} SELECT COUNT(*) AS n FROM refs`,
    )
    .get(args);

  if (!count) throw new Error("count");

  const items = db
    .prepare<RefPageArgs, ExportRef>(
      `
    ${REFS_SQL} SELECT repo, file, line, role FROM refs
    ORDER BY repo, file, line, role LIMIT :limit OFFSET :offset
  `,
    )
    .all({ ...args, limit: query.pageSize, offset: offsetOf(query) });

  return {
    items,
    total: asInt(count.n),
    page: query.page,
    pageSize: query.pageSize,
  };
}

function offsetOf(query: PageQuery): number {
  const offset = query.page * query.pageSize;

  return Number.isSafeInteger(offset) ? offset : Number.MAX_SAFE_INTEGER;
}
