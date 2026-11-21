import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { ChainRow } from "../src/api/chain/types.ts";
import type { Page } from "../src/api/common/types.ts";
import type { PageQuery } from "./page.ts";
import { asInt, SliceNotFound } from "./sql-util.ts";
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
  FROM fact_data
  WHERE role = 'decl'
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

  const chain: ChainRow[] = [];

  for (const row of rows) {
    const next = toChainRow(row);

    if (next) {
      chain.push(next);
    }
  }

  return chain;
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

export function readDeclPage(db: IndexDb, query: PageQuery): Page<ChainRow> {
  const total = declTotal(db);

  const rows = db
    .prepare<[number, number], ChainSqlRow>(declPageSql(query))
    .all(query.pageSize, pageOffset(query));

  const items: ChainRow[] = [];

  for (const row of rows) {
    const next = toChainRow(row);

    if (next) {
      items.push(next);
    }
  }

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

function declTotal(db: IndexDb): number {
  const row = db.prepare<[], { n: SqlInt }>(DECL_TOTAL_SQL).get();

  if (!row || row.n == null) {
    throw new Error("count");
  }

  return asInt(row.n);
}

function declPageSql(query: PageQuery): string {
  // MATERIALIZED фиксирует страницу до загрузки сниппетов и метаданных.
  return `
WITH page AS MATERIALIZED (
${columnOf(query.sort) === SYMBOL_ORDER ? symbolPageSql(query) : sortedDeclPageSql(query)}
)
SELECT
${CHAIN_COLUMNS}
${CHAIN_FROM.replace("FROM fact f", "FROM page p CROSS JOIN fact f")}
WHERE f.id = p.id
ORDER BY ${orderBy(query, "p.")}
`;
}

function symbolPageSql(query: PageQuery): string {
  // CROSS JOIN сохраняет обход строкового индекса и раннюю остановку LIMIT.
  return `
SELECT f.id AS id, s.value AS symbol
FROM fact_string s CROSS JOIN fact_data f
WHERE f.symbol_id = s.id AND f.role = 'decl'
  AND f.id = (
    SELECT candidate.id
    FROM fact_data candidate
    JOIN fact_file ff ON ff.repo = candidate.repo AND ff.id = candidate.file_id
    WHERE candidate.symbol_id = f.symbol_id AND candidate.repo = f.repo
      AND candidate.role = 'decl'
    ORDER BY ff.file, candidate.line, candidate.id
    LIMIT 1
  )
ORDER BY ${orderBy(query)}
LIMIT ? OFFSET ?
`;
}

function sortedDeclPageSql(query: PageQuery): string {
  const source = sortSource(columnOf(query.sort));

  return `
SELECT id, symbol, sort_value
FROM (
  SELECT
    f.id AS id, symbol.value AS symbol, ${source.value} AS sort_value
  FROM (
    SELECT CASE WHEN groups.variants = 1 THEN groups.first_id ELSE (
      SELECT candidate.id FROM fact_data candidate
      JOIN fact_file ff ON ff.repo = candidate.repo AND ff.id = candidate.file_id
      WHERE candidate.symbol_id = groups.symbol_id AND candidate.repo = groups.repo
        AND candidate.role = 'decl'
      ORDER BY ff.file, candidate.line, candidate.id LIMIT 1
    ) END AS id
    FROM (
      SELECT symbol_id, repo, MIN(id) AS first_id, COUNT(*) AS variants
      FROM fact_data WHERE role = 'decl' GROUP BY symbol_id, repo
    ) groups
  ) winners
  JOIN fact_data f ON f.id = winners.id
  JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
  JOIN fact_string symbol ON symbol.id = f.symbol_id
  ${source.join}
) winners
ORDER BY ${orderBy(query)}
LIMIT ? OFFSET ?
`;
}

function sortSource(column: string): { value: string; join: string } {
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

function orderBy(query: PageQuery, prefix = ""): string {
  const column = columnOf(query.sort);
  const dir = query.dir === "desc" ? "DESC" : "ASC";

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

function chainRole(value: string): ChainRow["role"] | undefined {
  if (
    value === "decl" ||
    value === "call" ||
    value === "ref" ||
    value === "type"
  ) {
    return value;
  }

  return undefined;
}

function toChainRow(row: ChainSqlRow): ChainRow | undefined {
  const role = chainRole(row.role);

  if (!role) {
    return undefined;
  }

  const next: ChainRow = {
    role,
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

  const declKind = asDeclKind(row.decl_kind);
  const access = asAccess(row.access);

  if (declKind) {
    next.declKind = declKind;
  }

  if (access) {
    next.access = access;
  }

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

function asDeclKind(value: string | null): Fact["declKind"] | undefined {
  if (
    value === "function" ||
    value === "class" ||
    value === "method" ||
    value === "variable" ||
    value === "parameter" ||
    value === "type" ||
    value === "type-parameter"
  ) {
    return value;
  }

  return undefined;
}

function asAccess(value: string | null): Fact["access"] | undefined {
  if (value === "read" || value === "write") {
    return value;
  }

  return undefined;
}

function strOrNull(value: string | null): string | null {
  if (value == null) {
    return null;
  }

  return value;
}
