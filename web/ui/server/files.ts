import type {
  EdgeKind,
  InEdge,
  OutEdge,
} from "../../../src/code-index/file-graph/types.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type {
  FileHead,
  FileSlice,
  FileTableRow,
} from "../src/api/files/types.ts";
import type { PageQuery } from "./page.ts";
import { asInt, asKind, intOrNull, SliceNotFound } from "./sql-util.ts";
import type { SqlInt } from "./sql-util.ts";

const FILE_SQL = `
SELECT repo, id, abs_path, tag, size
FROM file
ORDER BY repo, id
`;

const FILE_ONE_SQL = `
SELECT repo, id, abs_path, tag, size
FROM file
WHERE repo = ? AND id = ?
`;

const EDGE_SQL = `
SELECT
  e.id AS id,
  e.repo AS repo,
  e.from_file AS from_file,
  e.to_file AS to_file,
  e.kind AS kind,
  e.line AS line,
  e.to_repo AS to_repo,
  s.name AS spec_name,
  s.line AS spec_line
FROM file_edge e
LEFT JOIN edge_specifier s ON s.edge_id = e.id
ORDER BY e.id, s.ord
`;

const EXPORT_SQL = `
SELECT repo, file, name, decl_file, line
FROM export
ORDER BY repo, file, name
`;

const FILE_COLUMNS = `
  f.repo AS repo,
  f.id AS id,
  f.tag AS tag,
  (SELECT COUNT(*) FROM file_edge e
    WHERE e.repo = f.repo AND e.to_file = f.id AND e.to_repo IS NULL)
    + (SELECT COUNT(*) FROM file_edge e
      WHERE e.to_repo = f.repo AND e.to_file = f.id) AS in_count,
  (SELECT COUNT(*) FROM file_edge e
    WHERE e.repo = f.repo AND e.from_file = f.id) AS out_count
`;

const PROD_FILE = "(f.tag IS NULL OR f.tag <> 'test')";

const ZERO_COLUMNS = `
  0 AS prod_count,
  0 AS test_count
`;

const PATH_ORDER = "f.id";

const FILE_ORDER = {
  repo: "f.repo",
  path: PATH_ORDER,
  tag: "CASE WHEN f.tag = 'test' THEN 1 ELSE 0 END",
  in: "in_count",
  out: "out_count",
  prod: "prod_count",
  test: "test_count",
} as const;

const FILE_MATCH = `
(? = '' OR f.repo = ?)
AND (
  ? = ''
  OR f.id = ?
  OR substr(f.id, 1, length(?) + 1) = ? || '/'
)
`;

type FileSortKey = keyof typeof FILE_ORDER;

type FileSqlRow = {
  repo: string;
  id: string;
  abs_path: string;
  tag: string | null;
  size: SqlInt;
};

type EdgeSqlRow = {
  id: number;
  repo: string;
  from_file: string;
  to_file: string;
  kind: string;
  line: number | null;
  to_repo: string | null;
  spec_name: string | null;
  spec_line: number | null;
};

type SpecRow = {
  name: string;
  line: number | null;
};

type EdgeGroup = {
  id: number;
  repo: string;
  fromFile: string;
  toFile: string;
  kind: EdgeKind;
  line: number | null;
  toRepo: string | null;
  specs: SpecRow[];
};

type ExportSqlRow = {
  repo: string;
  file: string;
  name: string;
  decl_file: string;
  line: number;
};

type FileTableSqlRow = {
  repo: string;
  id: string;
  tag: string | null;
  in_count: SqlInt;
  out_count: SqlInt;
  prod_count: SqlInt;
  test_count: SqlInt;
};

type FileFilter = {
  hideTest: boolean;
  repo: string;
  prefix: string;
};

type FilterArgs = [string, string, string, string, string, string];

type PageArgs = [...FilterArgs, number, number];

export function readFiles(
  db: IndexDb,
  graphOnly = false,
  withExports = true,
): FileSlice[] {
  const fileRows = db.prepare<[], FileSqlRow>(FILE_SQL).all();

  const edgeRows = db
    .prepare<[], EdgeSqlRow>(
      graphOnly
        ? `SELECT id, repo, from_file, to_file, kind, line, to_repo,
        NULL AS spec_name, NULL AS spec_line FROM file_edge ORDER BY id`
        : EDGE_SQL,
    )
    .all();

  const exportRows = withExports
    ? db.prepare<[], ExportSqlRow>(EXPORT_SQL).all()
    : [];

  const files = new Map<string, FileSlice>();

  for (const row of fileRows) {
    const slice: FileSlice = {
      id: row.id,
      absPath: row.abs_path,
      repo: row.repo,
      size: intOrNull(row.size),
      out: [],
      in: [],
      exports: {},
    };

    if (row.tag === "test") {
      slice.tag = "test";
    }

    files.set(fileKey(row.repo, row.id), slice);
  }

  for (const edge of groupEdges(edgeRows)) {
    attachEdge(files, edge);
  }

  for (const row of exportRows) {
    const node = files.get(fileKey(row.repo, row.file));

    if (!node) {
      continue;
    }

    node.exports[row.name] = { file: row.decl_file, line: row.line };
  }

  return [...files.values()];
}

export function readFileRow(db: IndexDb, repo: string, id: string): FileHead {
  const row = db
    .prepare<[string, string], FileSqlRow>(FILE_ONE_SQL)
    .get(repo, id);

  if (!row) {
    throw new SliceNotFound();
  }

  const head: FileHead = {
    id: row.id,
    absPath: row.abs_path,
    repo: row.repo,
    size: intOrNull(row.size),
  };

  if (row.tag === "test") {
    head.tag = "test";
  }

  return head;
}

export function readFileTable(
  db: IndexDb,
  query: PageQuery,
  hideTest: boolean,
  repo: string | null = null,
  prefix = "",
): Page<FileTableRow> {
  const filter: FileFilter = {
    hideTest,
    repo: repo ?? "",
    prefix,
  };

  const total = fileTotal(db, filter);

  const rows = fileRows(
    db,
    query,
    filter,
  );

  const items: FileTableRow[] = [];

  for (const row of rows) {
    items.push(toFileTableRow(row));
  }

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

function attachEdge(files: Map<string, FileSlice>, edge: EdgeGroup): void {
  const from = files.get(fileKey(edge.repo, edge.fromFile));

  if (from) {
    from.out.push(outEdge(edge));
  }

  const targetRepo = edge.toRepo ?? edge.repo;
  const target = files.get(fileKey(targetRepo, edge.toFile));

  if (target) {
    target.in.push(inEdge(edge, target.repo));
  }
}

function groupEdges(rows: EdgeSqlRow[]): EdgeGroup[] {
  const groups = new Map<number, EdgeGroup>();
  const order: EdgeGroup[] = [];

  for (const row of rows) {
    let group = groups.get(row.id);

    if (!group) {
      const kind = asKind(row.kind);

      if (!kind) {
        continue;
      }

      group = {
        id: row.id,
        repo: row.repo,
        fromFile: row.from_file,
        toFile: row.to_file,
        kind,
        line: row.line,
        toRepo: row.to_repo,
        specs: [],
      };

      groups.set(row.id, group);
      order.push(group);
    }

    if (row.spec_name != null) {
      group.specs.push({ name: row.spec_name, line: row.spec_line });
    }
  }

  return order;
}

function outEdge(edge: EdgeGroup): OutEdge {
  const next: OutEdge = {
    to: edge.toFile,
    kind: edge.kind,
    specifiers: namesOf(edge.specs),
  };

  stampEdge(
    next,
    edge.line,
    edge.specs,
  );

  if (edge.toRepo != null) {
    next.repo = edge.toRepo;
  }

  return next;
}

function inEdge(edge: EdgeGroup, targetRepo: string): InEdge {
  const next: InEdge = {
    from: edge.fromFile,
    kind: edge.kind,
    specifiers: namesOf(edge.specs),
  };

  stampEdge(
    next,
    edge.line,
    edge.specs,
  );

  if (edge.repo !== targetRepo) {
    next.repo = edge.repo;
  }

  return next;
}

function stampEdge(
  edge: { line?: number; nameLine?: Record<string, number> },
  statementLine: number | null,
  specs: SpecRow[],
): void {
  if (statementLine != null) {
    edge.line = statementLine;
  }

  const nameLine = nameLineOf(specs);

  if (nameLine) {
    edge.nameLine = nameLine;
  }
}

function namesOf(specs: SpecRow[]): string[] {
  const names: string[] = [];

  for (const spec of specs) {
    names.push(spec.name);
  }

  return names;
}

function nameLineOf(specs: SpecRow[]): Record<string, number> | undefined {
  const lines: Record<string, number> = {};
  let count = 0;

  for (const spec of specs) {
    if (spec.line != null) {
      lines[spec.name] = spec.line;
      count += 1;
    }
  }

  if (count === 0) {
    return undefined;
  }

  return lines;
}

function fileKey(repo: string, id: string): string {
  return `${repo}\0${id}`;
}

function fileTotal(db: IndexDb, filter: FileFilter): number {
  const row = db
    .prepare<FilterArgs, { n: SqlInt }>(fileTotalSql(filter.hideTest))
    .get(...filterArgs(filter));

  if (!row || row.n == null) {
    throw new Error("count");
  }

  return asInt(row.n);
}

function fileRows(
  db: IndexDb,
  query: PageQuery,
  filter: FileFilter,
): FileTableSqlRow[] {
  const offset = pageOffset(query);
  const match = filterArgs(filter);

  return db
    .prepare<PageArgs, FileTableSqlRow>(
      fileTableSql(
        query,
        filter.hideTest,
        filter.repo !== "",
      ),
    )
    .all(
      ...match,
      query.pageSize,
      offset,
    );
}

function fileTotalSql(hideTest: boolean): string {
  return `
SELECT COUNT(*) AS n
FROM file f
${fileWhere(hideTest)}
`;
}

function fileTableSql(
  query: PageQuery,
  hideTest: boolean,
  counted: boolean,
): string {
  const counts = counted
    ? `${deadCount(true)} AS prod_count, ${deadCount(false)} AS test_count`
    : ZERO_COLUMNS;

  const column = columnOf(query.sort);

  const pageFirst = ![
    "in_count",
    "out_count",
    "prod_count",
    "test_count",
  ].includes(column);

  // Счётчики не влияют на порядок этих колонок: считаем только страницу.
  const page = pageFirst
    ? `WITH page_files AS MATERIALIZED (
        SELECT f.repo, f.id, f.tag FROM file f
        ${fileWhere(hideTest)}
        ORDER BY ${orderBy(query)} LIMIT ? OFFSET ?
      )`
    : "";

  return `
${page}
SELECT
${FILE_COLUMNS},
${counts}
FROM ${pageFirst ? "page_files" : "file"} f
${pageFirst ? "" : fileWhere(hideTest)}
ORDER BY ${orderBy(query)}
${pageFirst ? "" : "LIMIT ? OFFSET ?"}
`;
}

function deadCount(prod: boolean): string {
  const tag = prod ? PROD_FILE : "f.tag = 'test'";
  const caller = prod ? "AND (source.tag IS NULL OR source.tag <> 'test')" : "";

  return `CASE WHEN ${tag} THEN (
    SELECT COUNT(*) FROM fact_file df
    JOIN fact_data d ON d.repo = df.repo AND d.file_id = df.id
    JOIN fact_string symbol ON symbol.id = d.symbol_id
    WHERE df.repo = f.repo AND df.file = f.id AND d.role = 'decl'
      AND NOT EXISTS (
        SELECT 1 FROM fact_data c
        JOIN fact_file cf ON cf.repo = c.repo AND cf.id = c.file_id
        JOIN file source ON source.repo = cf.repo AND source.id = cf.file
        WHERE c.origin_symbol_id = d.symbol_id AND symbol.value <> ''
          AND c.repo = d.repo AND c.role = 'call' ${caller}
      )
  ) ELSE 0 END`;
}

function fileWhere(hideTest: boolean): string {
  if (hideTest) {
    return `WHERE ${FILE_MATCH} AND ${PROD_FILE}`;
  }

  return `WHERE ${FILE_MATCH}`;
}

function filterArgs(filter: FileFilter): FilterArgs {
  return [
    filter.repo,
    filter.repo,
    filter.prefix,
    filter.prefix,
    filter.prefix,
    filter.prefix,
  ];
}

function orderBy(query: PageQuery): string {
  const column = columnOf(query.sort);
  const dir = query.dir === "desc" ? "DESC" : "ASC";

  if (column === PATH_ORDER) {
    return `${PATH_ORDER} ${dir}, f.repo ASC`;
  }

  return `${column} ${dir}, ${PATH_ORDER} ASC, f.repo ASC`;
}

function columnOf(sort: string | null): string {
  if (sort !== null && isFileSort(sort)) {
    return FILE_ORDER[sort];
  }

  return PATH_ORDER;
}

function isFileSort(sort: string): sort is FileSortKey {
  return Object.hasOwn(FILE_ORDER, sort);
}

function pageOffset(query: PageQuery): number {
  const offset = query.page * query.pageSize;

  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Number.MAX_SAFE_INTEGER;
  }

  return offset;
}

function toFileTableRow(row: FileTableSqlRow): FileTableRow {
  const item: FileTableRow = {
    repo: row.repo,
    id: row.id,
    inCount: asInt(row.in_count),
    outCount: asInt(row.out_count),
    prod: asInt(row.prod_count),
    test: asInt(row.test_count),
  };

  if (row.tag === "test") {
    item.tag = "test";
  }

  return item;
}
