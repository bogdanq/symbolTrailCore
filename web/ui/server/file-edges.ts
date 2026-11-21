import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { FileEdgeDirection, FileEdgeRow } from "../src/api/files/types.ts";
import type { PageQuery } from "./page.ts";
import { edgeNamesCursor } from "./file-edge-names.ts";
import { DEFAULT_PAGE_SIZE } from "./page.ts";
import { readFileRow } from "./files.ts";
import { asInt, asKind, SliceNotFound } from "./sql-util.ts";

type EdgeRow = {
  id: number;
  repo: string;
  from_file: string;
  to_file: string;
  to_repo: string;
  kind: string;
  line: number | null;
  ord: number | null;
  names_total: number;
  name: string | null;
  spec_line: number | null;
  decl_file: string | null;
  decl_line: number | null;
};

export function readFileEdges(
  db: IndexDb,
  repo: string,
  file: string,
  direction: string,
  query: PageQuery,
  world: string,
): Page<FileEdgeRow> {
  if (direction !== "in" && direction !== "out") {
    throw new SliceNotFound();
  }

  readFileRow(
    db,
    repo,
    file,
  );

  const where = edgeWhere(direction);

  const count = db
    .prepare<[string, string], { n: number }>(
      `SELECT COUNT(*) AS n FROM file_edge e WHERE ${where}`,
    )
    .get(repo, file);

  if (!count) {
    throw new Error("count");
  }

  const offset = query.page * query.pageSize;

  const rows = db
    .prepare<[string, string, string, number, number, string], EdgeRow>(
      `
WITH selected AS MATERIALIZED (
  SELECT e.*, COALESCE(e.to_repo, e.repo) AS target_repo
  FROM file_edge e
  WHERE ${where}
  ORDER BY
    CASE WHEN ${direction === "in" ? "e.repo" : "COALESCE(e.to_repo, e.repo)"} = ? THEN 0 ELSE 1 END,
    ${direction === "in" ? "e.repo, e.from_file" : "COALESCE(e.to_repo, e.repo), e.to_file"},
    e.kind, e.line, e.id
  LIMIT ? OFFSET ?
), selected_names AS MATERIALIZED (
  SELECT e.*,
    (SELECT COUNT(*) FROM edge_specifier WHERE edge_id = e.id) AS names_total
  FROM selected e
)
SELECT e.id, e.repo, e.from_file, e.to_file, e.target_repo AS to_repo,
  e.kind, e.line, s.ord, s.name, s.line AS spec_line,
  e.names_total,
  x.decl_file, x.line AS decl_line
FROM selected_names e
LEFT JOIN edge_specifier s ON s.edge_id = e.id AND s.ord IN (
  SELECT ord FROM edge_specifier WHERE edge_id = e.id
  ORDER BY ord LIMIT ${DEFAULT_PAGE_SIZE}
)
LEFT JOIN export x ON x.repo = e.target_repo AND x.file = e.to_file AND x.name = s.name
ORDER BY
  CASE WHEN ${direction === "in" ? "e.repo" : "e.target_repo"} = ? THEN 0 ELSE 1 END,
  ${direction === "in" ? "e.repo, e.from_file" : "e.target_repo, e.to_file"},
  e.kind, e.line, e.id, s.ord
`,
    )
    .all(
      repo,
      file,
      repo,
      query.pageSize,
      Number.isSafeInteger(offset) ? offset : Number.MAX_SAFE_INTEGER,
      repo,
    );

  const items: FileEdgeRow[] = [];
  let current: FileEdgeRow | undefined;

  for (const row of rows) {
    if (current?.id !== row.id) {
      const kind = asKind(row.kind);

      if (!kind) {
        throw new Error("edge kind");
      }

      current = {
        id: asInt(row.id),
        fromRepo: row.repo,
        fromFile: row.from_file,
        toRepo: row.to_repo,
        toFile: row.to_file,
        kind,
        line: row.line,
        names: [],
        namesTotal: asInt(row.names_total),
        namesCursor: null,
      };

      items.push(current);
    }

    if (row.name !== null && row.ord !== null) {
      current.names.push({
        ord: asInt(row.ord),
        name: row.name,
        line: row.spec_line,
        declaration:
          row.decl_file !== null && row.decl_line !== null
            ? { file: row.decl_file, line: row.decl_line }
            : null,
      });
    }
  }

  for (const item of items) {
    const last = item.names[item.names.length - 1];

    if (last && item.namesTotal > item.names.length) {
      item.namesCursor = edgeNamesCursor(
        world,
        item.id,
        last.ord,
      );
    }
  }

  return {
    items,
    total: asInt(count.n),
    page: query.page,
    pageSize: query.pageSize,
  };
}

function edgeWhere(direction: FileEdgeDirection): string {
  return direction === "in"
    ? "COALESCE(e.to_repo, e.repo) = ? AND e.to_file = ?"
    : "e.repo = ? AND e.from_file = ?";
}
