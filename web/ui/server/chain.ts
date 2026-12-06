import type { IndexDb } from "../../../src/sqlite/open.ts";
import {
  isChainAccess,
  isChainRole,
  isDeclKind,
  type ChainRow,
  type DeclPageFilters,
} from "../src/api/chain/types.ts";
import type { Page } from "../src/api/common/types.ts";
import type { PageQuery } from "./page.ts";
import { registerSearchLower, SliceNotFound } from "./sql-util.ts";
import type { SqlInt } from "./sql-util.ts";

const CHAIN_COLUMNS = `
  f.repo AS repo,
  f.file AS file,
  f.line AS line,
  f.role AS role,
  f.name AS name,
  f.symbol AS symbol,
  f.decl_kind AS decl_kind,
  f.parent AS parent,
  f.origin_file AS origin_file,
  f.origin_symbol AS origin_symbol,
  f.origin_repo AS origin_repo,
  f.access AS access,
  f.name_start AS name_start,
  f.call_start AS call_start,
  d.signature AS signature,
  d.span_start AS span_start,
  d.span_end AS span_end,
  dl.line_start AS line_start,
  dl.line_end AS line_end,
  c.text AS snippet
`;

const CHAIN_FROM = `
FROM fact f
LEFT JOIN decl d ON d.fact_id = f.id
LEFT JOIN decl_line dl ON dl.repo = f.repo AND dl.symbol = f.symbol
LEFT JOIN chunk c
  ON c.repo = f.repo
 AND c.file = f.file
 AND c.symbol = f.symbol
 AND f.role = 'decl'
`;

const CHAIN_SELECT = `
SELECT
${CHAIN_COLUMNS}
${CHAIN_FROM}
`;

const CHAIN_SQL = `
${CHAIN_SELECT}
WHERE f.repo = ? AND f.role IN ('decl', 'call', 'ref', 'type')
ORDER BY f.file, f.line, f.id
`;

const DECL_SQL = `
${CHAIN_SELECT}
WHERE f.repo = ? AND f.file = ? AND f.symbol = ? AND f.role = 'decl'
ORDER BY f.line, f.id
LIMIT 1
`;

const SYMBOL_ORDER = "symbol";

const DECL_ORDER = {
  symbol: SYMBOL_ORDER,
  snippet: "snippet",
  line: "line",
  name: "name",
  file: "file",
  kind: "decl_kind",
  signature: "signature",
  repo: "repo",
  lineStart: "line_start",
  lineEnd: "line_end",
  spanStart: "span_start",
  spanEnd: "span_end",
  parent: "parent",
} as const;

type DeclSortKey = keyof typeof DECL_ORDER;

const DECL_TOTAL_SQL = `
SELECT COUNT(*) AS n
FROM (
  SELECT 1
  FROM decl_candidates
  GROUP BY symbol_id, repo
) winners
`;

type ChainSqlRow = {
  repo: string;
  file: string;
  line: number;
  role: string;
  name: string;
  symbol: string;
  decl_kind: string | null;
  parent: string | null;
  origin_file: string | null;
  origin_symbol: string | null;
  origin_repo: string | null;
  access: string | null;
  name_start: number | null;
  call_start: number | null;
  signature: string | null;
  span_start: number | null;
  span_end: number | null;
  line_start: number | null;
  line_end: number | null;
  snippet: string | null;
};

export function readChain(
  db: IndexDb,
  repo: string,
  file?: string,
  start = 1,
  end = Number.MAX_SAFE_INTEGER,
): ChainRow[] {
  if (repo === "") {
    return [];
  }

  const rows =
    file === undefined
      ? db.prepare<[string], ChainSqlRow>(CHAIN_SQL).all(repo)
      : db
          .prepare<[string, string, number, number], ChainSqlRow>(
            `
        ${CHAIN_SELECT.replace("c.text AS snippet", "NULL AS snippet")}
        WHERE f.repo = ? AND f.file = ? AND f.line BETWEEN ? AND ?
          AND f.role IN ('decl', 'call') ORDER BY f.line, f.id
      `,
          )
          .all(
            repo,
            file,
            start,
            end,
          );

  return toChainRows(rows);
}

export function readDeclHead(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
): ChainRow {
  const row = db.prepare<[string, string, string], ChainSqlRow>(DECL_SQL).get(
    repo,
    file,
    symbol,
  );

  if (!row) {
    throw new SliceNotFound();
  }

  const next = toChainRow(row);

  if (!next || next.role !== "decl") {
    throw new SliceNotFound();
  }

  return next;
}

export function readDeclPage(
  db: IndexDb,
  query: PageQuery,
  filters: DeclPageFilters = { hideTest: false, name: "" },
): Page<ChainRow> {
  const name = filters.name.trim().toLowerCase();
  const matchName = name !== "";

  if (matchName) {
    registerSearchLower(db);
  }

  const candidates = declCandidatesSql(filters.hideTest, matchName);
  const offset = pageOffset(query);

  // Подсчёт и выборка читают одну версию индекса при параллельной публикации.
  return db.transaction(() => {
    const total = declTotal(
      db,
      candidates,
      name,
    );

    const page = { total, page: query.page, pageSize: query.pageSize };

    if (offset >= total) {
      return { ...page, items: [] };
    }

    const sql = declPageSql(
      query,
      candidates,
      matchName,
    );

    const rows = db
      .prepare<[{ name: string; limit: number; offset: number }], ChainSqlRow>(
        sql,
      )
      .all({ name, limit: query.pageSize, offset });

    return { ...page, items: toChainRows(rows) };
  })();
}

function declCandidatesSql(hideTest: boolean, matchName: boolean): string {
  const test = hideTest
    ? `AND f.file_id NOT IN (
    SELECT ff.id FROM file source
    JOIN fact_file ff ON ff.repo = source.repo AND ff.file = source.id
    WHERE source.tag = 'test'
  )`
    : "";

  const name = matchName ? "AND instr(search_lower(f.name), @name) > 0" : "";

  return `decl_candidates AS NOT MATERIALIZED (
  SELECT f.* FROM fact_data f WHERE f.role = 'decl'
  ${test}
  ${name}
)`;
}

function declTotal(db: IndexDb, candidates: string, name: string): number {
  const row = db
    .prepare<[{ name: string }], { n: SqlInt }>(
      `WITH ${candidates} ${DECL_TOTAL_SQL}`,
    )
    .get({ name });

  const total = Number(row?.n ?? NaN);

  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError("Некорректное количество вершин");
  }

  return total;
}

function declPageSql(
  query: PageQuery,
  candidates: string,
  matchName: boolean,
): string {
  const column = columnOf(query.sort);
  const order = orderBy(column, query.dir);

  const pageOrder = orderBy(
    column,
    query.dir,
    "p.",
  );

  const page =
    column === SYMBOL_ORDER && !matchName
      ? symbolPageSql(order)
      : sortedDeclPageSql(column, order);

  // MATERIALIZED фиксирует страницу до загрузки сниппетов и метаданных.
  return `
WITH ${candidates}, page AS MATERIALIZED (
${page}
)
SELECT
${CHAIN_COLUMNS}
${CHAIN_FROM.replace("FROM fact f", "FROM page p CROSS JOIN fact f")}
WHERE f.id = p.id
ORDER BY ${pageOrder}
`;
}

function declWinnerSql(group: "f" | "groups"): string {
  return `
    SELECT candidate.id
    FROM decl_candidates candidate
    JOIN fact_file ff ON ff.repo = candidate.repo AND ff.id = candidate.file_id
    WHERE candidate.symbol_id = ${group}.symbol_id AND candidate.repo = ${group}.repo
    ORDER BY ff.file, candidate.line, candidate.id
    LIMIT 1
  `;
}

function symbolPageSql(order: string): string {
  // CROSS JOIN сохраняет обход строкового индекса и раннюю остановку LIMIT.
  return `
SELECT f.id AS id, s.value AS symbol
FROM fact_string s CROSS JOIN decl_candidates f
WHERE f.symbol_id = s.id
  AND f.id = (${declWinnerSql("f")})
ORDER BY ${order}
LIMIT @limit OFFSET @offset
`;
}

function sortedDeclPageSql(column: string, order: string): string {
  const source = sortSource(column);

  return `
SELECT id, symbol, sort_value
FROM (
  SELECT
    f.id AS id, symbol.value AS symbol, ${source.value} AS sort_value
  FROM (
    SELECT CASE WHEN groups.variants = 1 THEN groups.first_id
      ELSE (${declWinnerSql("groups")}) END AS id
    FROM (
      SELECT symbol_id, repo, MIN(id) AS first_id, COUNT(*) AS variants
      FROM decl_candidates GROUP BY symbol_id, repo
    ) groups
  ) winners
  JOIN fact_data f ON f.id = winners.id
  JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
  JOIN fact_string symbol ON symbol.id = f.symbol_id
  ${source.join}
) winners
ORDER BY ${order}
LIMIT @limit OFFSET @offset
`;
}

function sortSource(column: string): { value: string; join: string } {
  if (column === SYMBOL_ORDER) return { value: "symbol.value", join: "" };

  if (
    column === "signature" ||
    column === "span_start" ||
    column === "span_end"
  ) {
    return {
      value: `d.${column}`,
      join: "LEFT JOIN decl d ON d.fact_id = f.id",
    };
  }

  if (column === "line_start" || column === "line_end") {
    return {
      value: `dl.${column}`,
      join: "LEFT JOIN decl_line dl ON dl.repo = f.repo AND dl.symbol = symbol.value",
    };
  }

  if (column === "snippet") {
    return {
      value: "c.text",
      join: `LEFT JOIN chunk c
        ON c.repo = f.repo AND c.file = ff.file AND c.symbol = symbol.value`,
    };
  }

  if (column === "file") return { value: "ff.file", join: "" };

  if (column === "parent") {
    return {
      value: "parent.value",
      join: "LEFT JOIN fact_string parent ON parent.id = f.parent_id",
    };
  }

  return { value: `f.${column}`, join: "" };
}

function orderBy(
  column: string,
  direction: PageQuery["dir"],
  prefix = "",
): string {
  const dir = direction === "desc" ? "DESC" : "ASC";

  if (column === SYMBOL_ORDER) {
    return `${prefix}symbol ${dir}, ${prefix}id ASC`;
  }

  return `${prefix}sort_value ${dir}, ${prefix}symbol ASC, ${prefix}id ASC`;
}

function columnOf(sort: string | null): string {
  if (sort !== null && isDeclSort(sort)) {
    return DECL_ORDER[sort];
  }

  return SYMBOL_ORDER;
}

function isDeclSort(sort: string): sort is DeclSortKey {
  return Object.hasOwn(DECL_ORDER, sort);
}

function pageOffset(query: PageQuery): number {
  const offset = query.page * query.pageSize;

  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Number.MAX_SAFE_INTEGER;
  }

  return offset;
}

function toChainRows(rows: ChainSqlRow[]): ChainRow[] {
  const items: ChainRow[] = [];

  for (const row of rows) {
    const item = toChainRow(row);

    if (item) {
      items.push(item);
    }
  }

  return items;
}

function toChainRow(row: ChainSqlRow): ChainRow | undefined {
  if (!isChainRole(row.role)) {
    return undefined;
  }

  const next: ChainRow = {
    role: row.role,
    name: row.name,
    symbol: row.symbol,
    line: row.line,
    file: row.file,
    repo: row.repo,
    originFile: strOrNull(row.origin_file),
    originSymbol: strOrNull(row.origin_symbol),
    originRepo: strOrNull(row.origin_repo),
    lineStart: row.line_start,
    lineEnd: row.line_end,
  };

  if (isDeclKind(row.decl_kind)) {
    next.declKind = row.decl_kind;
  }

  if (isChainAccess(row.access)) {
    next.access = row.access;
  }

  if (row.name_start != null) next.name_start = row.name_start;

  if (row.call_start != null) next.call_start = row.call_start;

  if (row.signature != null) {
    next.signature = row.signature;
  }

  if (row.span_start != null) {
    next.span_start = row.span_start;
  }

  if (row.span_end != null) {
    next.span_end = row.span_end;
  }

  if (row.parent != null) {
    next.parent = row.parent;
  }

  if (row.snippet != null && row.snippet !== "") {
    next.snippet = row.snippet;
  }

  return next;
}

function strOrNull(value: string | null): string | null {
  if (value == null) {
    return null;
  }

  return value;
}
