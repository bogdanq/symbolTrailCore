import type { IndexDb } from "../../../src/sqlite/open.ts";
import { isDeclKind, type ChainRow } from "../src/api/chain/types.ts";
import type { FileSlice } from "../src/api/files/types.ts";
import { canvasGraph } from "../src/pages/repo/utils/repo-view.ts";
import { asKind, graphUsage, intOrNull, readFactStrings } from "./sql-util.ts";

function inPrefix(column: string): string {
  return `(:prefix = '' OR ${column} = :prefix
    OR substr(${column}, 1, length(:prefix) + 1) = :prefix || '/')`;
}

// Отбор по словарю путей использует индекс origin_file до декодирования фактов.
const SCOPED_FACTS = `
WITH usages AS MATERIALIZED (
  SELECT c.id, c.origin_symbol_id
  FROM fact_string origin CROSS JOIN fact_data c
  WHERE (origin.value = :prefix
    OR (origin.value >= :prefix || '/' AND origin.value < :prefix || '0'))
    AND c.origin_file_id = origin.id AND c.repo = :repo
    AND ${graphUsage("c")}
), symbols AS (
  SELECT d.symbol_id FROM fact_file df CROSS JOIN fact_data d
  WHERE df.repo = :repo AND ${inPrefix("df.file")}
    AND d.repo = df.repo AND d.file_id = df.id AND d.role = 'decl'
  UNION
  SELECT origin_symbol_id FROM usages
), selected AS (
  SELECT d.id FROM symbols s CROSS JOIN fact_data d
  WHERE d.symbol_id = s.symbol_id AND d.repo = :repo AND d.role = 'decl'
  UNION ALL
  SELECT id FROM usages
)
`;

type DeclOffsets = { fact_id: number; span_start: number; span_end: number };

function declarationOffsets(
  db: IndexDb,
  ids: number[],
): Map<number, DeclOffsets> {
  if (ids.length === 0) return new Map();

  const rows = db
    .prepare<[string], DeclOffsets>(
      `
    SELECT fact_id, span_start, span_end FROM decl
    WHERE fact_id IN (SELECT value FROM json_each(?))
      AND span_start IS NOT NULL AND span_end IS NOT NULL
  `,
    )
    .all(JSON.stringify(ids));

  return new Map(rows.map((row) => [row.fact_id, row]));
}

type ScopedRow = ChainRow & {
  id: number;
  decl_kind: string | null;
  parent_symbol: string | null;
  use_start: number | null;
};

function rowHints(
  role: ChainRow["role"],
  kind: string | null,
  parent: string | undefined,
  start: number | null,
  offsets: DeclOffsets | undefined,
): Partial<ChainRow> {
  return {
    ...(isDeclKind(kind) ? { declKind: kind } : {}),
    ...(parent === undefined ? {} : { parent }),
    ...(start === null ? {} : { name_start: start }),
    ...(offsets === undefined
      ? {}
      : { span_start: offsets.span_start, span_end: offsets.span_end }),
    ...(role === "ref" ? { access: "read" as const } : {}),
  };
}

function mapRows(db: IndexDb, scope: Scope): ChainRow[] {
  if (scope.prefix === "") {
    return fullMapRows(
      db,
      scope.repo,
      scope.hidden !== 0,
    );
  }

  // Все объявления выбранных symbol сохраняют первое имя при дубликатах.
  const selection = `${SCOPED_FACTS}
    SELECT f.* FROM selected choice CROSS JOIN fact_data f
    WHERE f.id = choice.id`;

  const hidden = scope.hidden
    ? `LEFT JOIN file source ON source.repo = f.repo AND source.id = ff.file
      LEFT JOIN file target ON target.repo = f.origin_home
        AND target.id = origin.value
      WHERE (source.tag IS NULL OR source.tag <> 'test')
        AND (target.tag IS NULL OR target.tag <> 'test')`
    : "";

  const selected = db
    .prepare<Scope, ScopedRow>(
      `
SELECT f.id, f.repo, ff.file, f.line, f.role, f.name, s.value AS symbol,
  origin.value AS originFile, os.value AS originSymbol,
  f.origin_repo AS originRepo, dl.line_start AS lineStart,
  dl.line_end AS lineEnd, f.decl_kind, parent.value AS parent_symbol,
  COALESCE(f.call_start, f.name_start) AS use_start
FROM (${selection}) f
JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
JOIN fact_string s ON s.id = f.symbol_id
LEFT JOIN fact_string origin ON origin.id = f.origin_file_id
LEFT JOIN fact_string os ON os.id = f.origin_symbol_id
LEFT JOIN fact_string parent ON parent.id = f.parent_id AND f.role = 'decl'
LEFT JOIN decl_line dl ON dl.repo = f.repo AND dl.symbol = s.value
${hidden}
ORDER BY ff.file, f.line, f.id
`,
    )
    .all(scope);

  const offsets = declarationOffsets(
    db,
    selected.filter((row) => row.role === "decl").map((row) => row.id),
  );

  return selected.map(
    ({ id, decl_kind, parent_symbol, use_start, ...row }) => ({
      ...row,
      ...rowHints(
        row.role,
        decl_kind,
        parent_symbol ?? undefined,
        use_start,
        offsets.get(id),
      ),
    }),
  );
}

const EXPORTS = `
SELECT file, name, decl_file, line FROM export
WHERE repo = :repo AND ${inPrefix("decl_file")}
ORDER BY file, name
`;

type Scope = { repo: string; prefix: string; hidden: number };

type FileRow = {
  id: string;
  abs_path: string;
  tag: string | null;
  size: number | bigint | null;
};

type ExportRow = {
  file: string;
  name: string;
  decl_file: string;
  line: number;
};

type PackedRow = [
  id: number,
  fileId: number,
  line: number,
  role: ChainRow["role"],
  name: string,
  symbolId: number,
  originFileId: number | null,
  originSymbolId: number | null,
  declKind: string | null,
  parentId: number | null,
  useStart: number | null,
];

type DeclLines = {
  id: number;
  symbol: string;
  lineStart: number | null;
  lineEnd: number | null;
};

function readPackedRows(
  db: IndexDb,
  repo: string,
  hidden: boolean,
): PackedRow[] {
  // Тестовые цели сопоставляются со словарём до чтения фактов.
  const targets = hidden
    ? `WITH hidden_targets AS MATERIALIZED (
        SELECT s.id, target.repo FROM file target
        JOIN fact_string s ON s.value = target.id
        WHERE target.tag = 'test'
      )`
    : "";

  const source = hidden
    ? `LEFT JOIN file source ON source.repo = ff.repo AND source.id = ff.file`
    : "";

  const target = hidden
    ? `LEFT JOIN hidden_targets target ON target.repo = f.origin_home
        AND target.id = f.origin_file_id`
    : "";

  const visible = hidden
    ? `AND (source.tag IS NULL OR source.tag <> 'test') AND target.id IS NULL`
    : "";

  // Числовые адреса и массивы сокращают копирование строк в корневой карте.
  return db
    .prepare<[string], PackedRow>(
      `
    ${targets}
    SELECT f.id, f.file_id, f.line, f.role, f.name, f.symbol_id,
      f.origin_file_id, f.origin_symbol_id, f.decl_kind,
      CASE WHEN f.role = 'decl' THEN f.parent_id END,
      COALESCE(f.call_start, f.name_start)
    FROM fact_file ff ${source} CROSS JOIN fact_data f ${target}
    WHERE ff.repo = ? AND f.repo = ff.repo AND f.file_id = ff.id
      AND (f.role = 'decl' OR (
        ${graphUsage("f")} AND f.origin_file_id IS NOT NULL
        AND f.origin_symbol_id IS NOT NULL AND f.origin_home = f.repo))
      ${visible}
  `,
    )
    .raw()
    .all(repo);
}

function fullMapRows(db: IndexDb, repo: string, hidden: boolean): ChainRow[] {
  const files = db
    .prepare<[string], { id: number; file: string }>(
      "SELECT id, file FROM fact_file WHERE repo = ? ORDER BY file",
    )
    .all(repo);

  const paths = new Map(files.map((file) => [file.id, file.file]));
  const order = new Map(files.map((file, index) => [file.id, index]));

  const packed = readPackedRows(
    db,
    repo,
    hidden,
  );

  packed.sort(
    ([leftId, leftFile, leftLine], [rightId, rightFile, rightLine]) =>
      (order.get(leftFile) ?? 0) - (order.get(rightFile) ?? 0) ||
      leftLine - rightLine ||
      leftId - rightId,
  );

  const declarationLines = db
    .prepare<[string], DeclLines>(
      `
    SELECT s.id, dl.symbol, dl.line_start AS lineStart, dl.line_end AS lineEnd
    FROM decl_line dl JOIN fact_string s ON s.value = dl.symbol
    WHERE dl.repo = ?
  `,
    )
    .all(repo);

  const lines = new Map(declarationLines.map((span) => [span.id, span]));
  const declIds: number[] = [];

  for (const [id, , , role] of packed) {
    if (role === "decl") declIds.push(id);
  }

  const offsets = declarationOffsets(db, declIds);

  const symbols = mapSymbols(
    packed,
    lines,
    offsets,
  );

  const needed = new Set<number>();

  for (const [
    ,
    ,
    ,
    role,
    ,
    symbolId,
    originFileId,
    originSymbolId,
    ,
    parentId,
  ] of packed) {
    if (role === "decl") {
      if (!symbols.has(symbolId)) continue;

      if (!lines.has(symbolId)) needed.add(symbolId);

      if (parentId !== null && !lines.has(parentId)) needed.add(parentId);
    }

    else {
      if (originFileId !== null && !lines.has(originFileId))
        needed.add(originFileId);

      if (originSymbolId !== null && !lines.has(originSymbolId))
        needed.add(originSymbolId);
    }
  }

  const strings = readFactStrings(db, needed);

  const text = (id: number) => lines.get(id)?.symbol ?? strings.get(id);

  const rows: ChainRow[] = [];

  for (const [
    id,
    fileId,
    line,
    role,
    name,
    symbolId,
    originFileId,
    originSymbolId,
    declKind,
    parentId,
    useStart,
  ] of packed) {
    if (role === "decl" && !symbols.has(symbolId)) continue;

    const file = paths.get(fileId);

    if (file === undefined) continue;

    const span = role === "decl" ? lines.get(symbolId) : undefined;

    rows.push({
      repo,
      file,
      line,
      role,
      name,
      symbol: role === "decl" ? (text(symbolId) ?? "") : "",
      originFile: originFileId === null ? null : (text(originFileId) ?? null),
      originSymbol:
        originSymbolId === null ? null : (text(originSymbolId) ?? null),
      originRepo: null,
      lineStart: span?.lineStart ?? null,
      lineEnd: span?.lineEnd ?? null,
      ...rowHints(
        role,
        declKind,
        parentId === null ? undefined : text(parentId),
        useStart,
        offsets.get(id),
      ),
    });
  }

  return rows;
}

type FileUsages = {
  lines: number[];
  offsets: number[];
  legacyLines: number[];
};

function mapSymbols(
  rows: readonly PackedRow[],
  lines: ReadonlyMap<number, DeclLines>,
  offsets: ReadonlyMap<number, DeclOffsets>,
): Set<number> {
  const byFile = new Map<number, FileUsages>();
  const related = new Set<number>();

  for (const [, fileId, line, role, , , , originSymbolId, , , start] of rows) {
    if (role === "decl") continue;

    const usages = byFile.get(fileId) ?? {
      lines: [],
      offsets: [],
      legacyLines: [],
    };

    usages.lines.push(line);

    if (start === null) usages.legacyLines.push(line);

    else usages.offsets.push(start);

    byFile.set(fileId, usages);

    if (originSymbolId !== null) related.add(originSymbolId);
  }

  // Строки уже отсортированы вместе с фактами, а позиции сортируются отдельно.
  for (const usages of byFile.values()) {
    usages.offsets.sort((left, right) => left - right);
  }

  for (const [id, fileId, , role, , symbolId] of rows) {
    if (role !== "decl") continue;

    const usages = byFile.get(fileId);

    if (
      usages &&
      containsUsage(
        usages,
        lines.get(symbolId),
        offsets.get(id),
      )
    ) {
      related.add(symbolId);
    }
  }

  const visible = new Set(related);

  for (const [, , , role, , symbolId, , , , parentId] of rows) {
    if (role !== "decl" || parentId === null) continue;

    if (related.has(symbolId) || related.has(parentId)) {
      visible.add(parentId);
      visible.add(symbolId);
    }
  }

  return visible;
}

function containsUsage(
  usages: FileUsages,
  lines: DeclLines | undefined,
  span: DeclOffsets | undefined,
): boolean {
  if (
    span !== undefined &&
    hasInRange(
      usages.offsets,
      span.span_start,
      span.span_end - 1,
    )
  ) {
    return true;
  }

  if (lines?.lineStart == null || lines.lineEnd == null) return false;

  return hasInRange(
    span === undefined ? usages.lines : usages.legacyLines,
    lines.lineStart,
    lines.lineEnd,
  );
}

function hasInRange(lines: number[], start: number, end: number): boolean {
  let left = 0;
  let right = lines.length;

  while (left < right) {
    const middle = Math.floor((left + right) / 2);

    if (lines[middle] < start) left = middle + 1;

    else right = middle;
  }

  return left < lines.length && lines[left] <= end;
}

function mapFiles(db: IndexDb, scope: Scope): FileSlice[] {
  const rows = db
    .prepare<Scope, FileRow>(
      `
    SELECT id, abs_path, tag, size FROM file
    WHERE repo = :repo
      AND (${inPrefix("id")} OR id IN (
        SELECT file FROM export
        WHERE repo = :repo AND ${inPrefix("decl_file")}
      ))
      AND (:hidden = 0 OR tag IS NULL OR tag <> 'test')
    ORDER BY id
  `,
    )
    .all(scope);

  const files = new Map<string, FileSlice>();

  for (const row of rows) {
    files.set(row.id, {
      id: row.id,
      repo: scope.repo,
      absPath: row.abs_path,
      size: intOrNull(row.size),
      ...(row.tag === "test" ? { tag: "test" as const } : {}),
      in: [],
      out: [],
      exports: {},
    });
  }

  const exports = db.prepare<Scope, ExportRow>(EXPORTS).all(scope);

  for (const row of exports) {
    const file = files.get(row.file);

    if (file) file.exports[row.name] = { file: row.decl_file, line: row.line };
  }

  const edges = db
    .prepare<
      Scope,
      {
        from_file: string;
        to_file: string;
        to_repo: string | null;
        kind: string;
      }
    >(
      `
    SELECT from_file, to_file, to_repo, kind FROM file_edge
    WHERE repo = :repo AND ${inPrefix("from_file")}
    ORDER BY id
  `,
    )
    .all(scope);

  for (const edge of edges) {
    const kind = asKind(edge.kind);

    if (!kind) continue;

    files.get(edge.from_file)?.out.push({
      to: edge.to_file,
      kind,
      specifiers: [],
      ...(edge.to_repo === null ? {} : { repo: edge.to_repo }),
    });
  }

  return [...files.values()];
}

export function readRepoMap(
  db: IndexDb,
  repo: string,
  prefix: string,
  hidden: boolean,
) {
  const scope: Scope = { repo, prefix, hidden: hidden ? 1 : 0 };
  const files = mapFiles(db, scope);
  const rows = mapRows(db, scope);

  return canvasGraph(
    "map",
    repo,
    prefix,
    files,
    rows,
    false,
  );
}
