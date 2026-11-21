import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { FileNameRow } from "../src/api/files/types.ts";
import { readFileRow } from "./files.ts";
import type { PageQuery } from "./page.ts";
import { asInt, asKind } from "./sql-util.ts";

const NAMES_FROM = `
FROM file_edge e
JOIN edge_specifier s ON s.edge_id = e.id
WHERE e.repo = ? AND e.from_file = ? AND s.name <> ''
`;

type NameSqlRow = {
  edge_id: number;
  ord: number;
  name: string;
  target_repo: string;
  target_file: string;
  kind: string;
};

export function readFileNames(
  db: IndexDb,
  repo: string,
  file: string,
  query: PageQuery,
): Page<FileNameRow> {
  readFileRow(
    db,
    repo,
    file,
  );

  const count = db
    .prepare<[string, string], { n: number }>(
      `
    SELECT COUNT(*) AS n FROM (
      SELECT 1 ${NAMES_FROM}
      GROUP BY s.name, COALESCE(e.to_repo, e.repo), e.to_file
    )
  `,
    )
    .get(repo, file);

  if (!count) throw new Error("count");

  const offset = query.page * query.pageSize;

  const rows = db
    .prepare<[string, string, number, number], NameSqlRow>(
      `
    WITH names AS (
      SELECT e.id AS edge_id, s.ord, s.name,
        COALESCE(e.to_repo, e.repo) AS target_repo,
        e.to_file AS target_file, e.kind,
        ROW_NUMBER() OVER (
          PARTITION BY s.name, COALESCE(e.to_repo, e.repo), e.to_file
          ORDER BY e.id, s.ord
        ) AS occurrence
      ${NAMES_FROM}
    )
    SELECT edge_id, ord, name, target_repo, target_file, kind
    FROM names WHERE occurrence = 1
    ORDER BY edge_id, ord
    LIMIT ? OFFSET ?
  `,
    )
    .all(
      repo,
      file,
      query.pageSize,
      Number.isSafeInteger(offset) ? offset : Number.MAX_SAFE_INTEGER,
    );

  const items = rows.map((row): FileNameRow => {
    const kind = asKind(row.kind);

    if (!kind) throw new Error("edge kind");

    return {
      edgeId: asInt(row.edge_id),
      ord: asInt(row.ord),
      name: row.name,
      targetRepo: row.target_repo,
      targetFile: row.target_file,
      kind,
    };
  });

  return {
    items,
    total: asInt(count.n),
    page: query.page,
    pageSize: query.pageSize,
  };
}
