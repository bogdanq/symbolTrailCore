import type { RepoEdge } from "../../../src/code-index/file-graph/types.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { RepoSlice, RepoTableRow } from "../src/api/repos/types.ts";
import type { PageQuery } from "./page.ts";
import { asInt, asKind, SliceNotFound } from "./sql-util.ts";
import type { SqlInt } from "./sql-util.ts";

const REPO_COLUMNS = `
  r.name AS name,
  r.root AS root,
  r.pkg AS pkg,
  r.at AS at,
  r.head_sha AS head_sha,
  (
    SELECT COUNT(*)
    FROM file f
    WHERE f.repo = r.name
  ) AS files,
  (
    SELECT COALESCE(SUM(f.size), 0)
    FROM file f
    WHERE f.repo = r.name
  ) AS bytes,
  (
    SELECT COUNT(*)
    FROM "commit" c
    WHERE c.repo = r.name
  ) AS sha_count
`;

const REPO_SQL = `
SELECT
${REPO_COLUMNS}
FROM repo r
ORDER BY r.name
`;

const REPO_ONE_SQL = `
SELECT
${REPO_COLUMNS}
FROM repo r
WHERE r.name = ?
`;

const REPO_OUT_SQL = `
SELECT
  repo AS repo,
  to_repo AS "to",
  kind AS kind,
  COUNT(*) AS n
FROM file_edge
WHERE to_repo IS NOT NULL
GROUP BY repo, to_repo, kind
ORDER BY repo, to_repo, kind
`;

const REPO_OUT_ONE_SQL = `
SELECT
  repo AS repo,
  to_repo AS "to",
  kind AS kind,
  COUNT(*) AS n
FROM file_edge
WHERE repo = ? AND to_repo IS NOT NULL
GROUP BY repo, to_repo, kind
ORDER BY to_repo, kind
`;

const NAME_ORDER = "r.name";

const REPO_ORDER = {
  name: NAME_ORDER,
  root: "r.root",
  pkg: "r.pkg",
  at: "r.at",
  files: "files",
  fanIn: "fan_in",
  sha: "sha_count",
  bytes: "bytes",
} as const;

type RepoSortKey = keyof typeof REPO_ORDER;

const REPO_TOTAL_SQL = "SELECT COUNT(*) AS n FROM repo";

type RepoSqlRow = {
  name: string;
  root: string;
  pkg: string | null;
  at: string;
  head_sha: string | null;
  files: SqlInt;
  bytes: SqlInt;
  sha_count: SqlInt;
};

type RepoOutSqlRow = {
  repo: string;
  to: string;
  kind: string;
  n: SqlInt;
};

type RepoTableSqlRow = RepoSqlRow & {
  fan_in: SqlInt;
};

export function readRepos(db: IndexDb): RepoSlice[] {
  const rows = db.prepare<[], RepoSqlRow>(REPO_SQL).all();
  const edges = db.prepare<[], RepoOutSqlRow>(REPO_OUT_SQL).all();
  const out = outByRepo(edges);
  const slices: RepoSlice[] = [];

  for (const row of rows) {
    slices.push(toRepoSlice(row, out));
  }

  return slices;
}

export function readRepoRow(db: IndexDb, name: string): RepoSlice {
  const row = db.prepare<[string], RepoSqlRow>(REPO_ONE_SQL).get(name);

  if (!row) {
    throw new SliceNotFound();
  }

  const edges = db.prepare<[string], RepoOutSqlRow>(REPO_OUT_ONE_SQL).all(name);

  return toRepoSlice(row, outByRepo(edges));
}

export function readRepoTable(
  db: IndexDb,
  query: PageQuery,
): Page<RepoTableRow> {
  const total = repoTotal(db);

  const rows = db
    .prepare<[number, number], RepoTableSqlRow>(repoTableSql(query))
    .all(query.pageSize, pageOffset(query));

  const items: RepoTableRow[] = [];

  for (const row of rows) {
    items.push(toRepoTableRow(row));
  }

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

function outByRepo(rows: RepoOutSqlRow[]): Map<string, RepoEdge[]> {
  const grouped = new Map<string, RepoEdge[]>();

  for (const row of rows) {
    const kind = asKind(row.kind);

    if (!kind) {
      continue;
    }

    const edge: RepoEdge = { to: row.to, kind, n: asInt(row.n) };
    const list = grouped.get(row.repo);

    if (list) {
      list.push(edge);
    }

    else {
      grouped.set(row.repo, [edge]);
    }
  }

  return grouped;
}

function toRepoSlice(row: RepoSqlRow, out: Map<string, RepoEdge[]>): RepoSlice {
  const slice: RepoSlice = {
    name: row.name,
    root: row.root,
    at: row.at,
    headSha: row.head_sha,
    files: asInt(row.files),
    bytes: asInt(row.bytes),
    shaCount: asInt(row.sha_count),
  };

  if (row.pkg != null) {
    slice.pkg = row.pkg;
  }

  const edges = out.get(row.name);

  if (edges && edges.length > 0) {
    slice.out = edges;
  }

  return slice;
}

function repoTotal(db: IndexDb): number {
  const row = db.prepare<[], { n: SqlInt }>(REPO_TOTAL_SQL).get();

  if (!row || row.n == null) {
    throw new Error("count");
  }

  return asInt(row.n);
}

function repoTableSql(query: PageQuery): string {
  return `
SELECT
${REPO_COLUMNS},
  COALESCE(fan.n, 0) AS fan_in
FROM repo r
LEFT JOIN (
  SELECT to_repo, COUNT(*) AS n
  FROM file_edge
  GROUP BY to_repo
) fan ON fan.to_repo = r.name
ORDER BY ${orderBy(query)}
LIMIT ? OFFSET ?
`;
}

function orderBy(query: PageQuery): string {
  const column = columnOf(query.sort);
  const dir = query.dir === "desc" ? "DESC" : "ASC";

  if (column === NAME_ORDER) {
    return `${NAME_ORDER} ${dir}`;
  }

  return `${column} ${dir}, ${NAME_ORDER} ASC`;
}

function columnOf(sort: string | null): string {
  if (sort !== null && isRepoSort(sort)) {
    return REPO_ORDER[sort];
  }

  return NAME_ORDER;
}

function isRepoSort(sort: string): sort is RepoSortKey {
  return Object.hasOwn(REPO_ORDER, sort);
}

function pageOffset(query: PageQuery): number {
  const offset = query.page * query.pageSize;

  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Number.MAX_SAFE_INTEGER;
  }

  return offset;
}

function toRepoTableRow(row: RepoTableSqlRow): RepoTableRow {
  const item: RepoTableRow = {
    name: row.name,
    root: row.root,
    at: row.at,
    headSha: row.head_sha,
    files: asInt(row.files),
    bytes: asInt(row.bytes),
    shaCount: asInt(row.sha_count),
    fanIn: asInt(row.fan_in),
  };

  if (row.pkg != null) {
    item.pkg = row.pkg;
  }

  return item;
}
