import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { ChainRow } from "../src/api/chain/types.ts";
import type { FileSlice } from "../src/api/files/types.ts";
import { canvasGraph } from "../src/pages/repo/utils/repo-view.ts";
import { asKind, intOrNull } from "./sql-util.ts";

function inPrefix(column: string): string {
  return `(:prefix = '' OR ${column} = :prefix
    OR substr(${column}, 1, length(:prefix) + 1) = :prefix || '/')`;
}

// Отбор по словарю путей использует индекс origin_file до декодирования фактов.
const SCOPED_FACTS = `
WITH calls AS MATERIALIZED (
  SELECT c.id, c.origin_symbol_id
  FROM fact_string origin CROSS JOIN fact_data c
  WHERE (origin.value = :prefix
    OR (origin.value >= :prefix || '/' AND origin.value < :prefix || '0'))
    AND c.origin_file_id = origin.id AND c.repo = :repo AND c.role = 'call'
), symbols AS (
  SELECT d.symbol_id FROM fact_file df CROSS JOIN fact_data d
  WHERE df.repo = :repo AND ${inPrefix("df.file")}
    AND d.repo = df.repo AND d.file_id = df.id AND d.role = 'decl'
  UNION
  SELECT origin_symbol_id FROM calls
), selected AS (
  SELECT d.id FROM symbols s CROSS JOIN fact_data d
  WHERE d.symbol_id = s.symbol_id AND d.repo = :repo AND d.role = 'decl'
  UNION ALL
  SELECT id FROM calls
)
`;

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

  return db
    .prepare<Scope, ChainRow>(
      `
SELECT f.repo, ff.file, f.line, f.role, f.name, s.value AS symbol,
  origin.value AS originFile, os.value AS originSymbol,
  f.origin_repo AS originRepo, dl.line_start AS lineStart,
  dl.line_end AS lineEnd
FROM (${selection}) f
JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
JOIN fact_string s ON s.id = f.symbol_id
LEFT JOIN fact_string origin ON origin.id = f.origin_file_id
LEFT JOIN fact_string os ON os.id = f.origin_symbol_id
LEFT JOIN decl_line dl ON dl.repo = f.repo AND dl.symbol = s.value
${hidden}
ORDER BY ff.file, f.line, f.id
`,
    )
    .all(scope);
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
  role: "decl" | "call",
  name: string,
  symbolId: number,
  symbol: string | null,
  originFileId: number | null,
  originSymbolId: number | null,
  lineStart: number | null,
  lineEnd: number | null,
];

function fullMapRows(db: IndexDb, repo: string, hidden: boolean): ChainRow[] {
  const files = db
    .prepare<[string], { id: number; file: string }>(
      `
    SELECT id, file FROM fact_file WHERE repo = ? ORDER BY file
  `,
    )
    .all(repo);

  const paths = new Map(files.map((file) => [file.id, file.file]));
  const order = new Map(files.map((file, index) => [file.id, index]));

  // Тестовые цели сопоставляются со словарём один раз, до чтения фактов.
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

  // Числовые адреса и массивы сокращают копирование сотен тысяч строк.
  // В корне внешних дверей нет: неразрешённые и внешние вызовы не нужны.
  const packed = db
    .prepare<[string], PackedRow>(
      `
    ${targets}
    SELECT f.id, f.file_id, f.line, f.role, f.name, f.symbol_id, NULL,
      f.origin_file_id, f.origin_symbol_id, NULL, NULL
    FROM fact_file ff ${source} CROSS JOIN fact_data f ${target}
    WHERE ff.repo = ? AND f.repo = ff.repo AND f.file_id = ff.id
      AND f.role IN ('decl', 'call')
      AND (f.role = 'decl' OR (f.origin_file_id IS NOT NULL
        AND f.origin_symbol_id IS NOT NULL AND f.origin_home = f.repo))
      ${visible}
  `,
    )
    .raw()
    .all(repo);

  const strings = new Map<number, string>();
  const needed = new Set<number>();

  // Интервалы и строки символов читаются один раз вместо JOIN для каждого факта.
  const declarations = db
    .prepare<[string], [number, string, number | null, number | null]>(
      `
    SELECT s.id, dl.symbol, dl.line_start, dl.line_end
    FROM decl_line dl JOIN fact_string s ON s.value = dl.symbol
    WHERE dl.repo = ?
  `,
    )
    .raw()
    .all(repo);

  const spans = new Map(declarations.map((row) => [row[0], row]));

  for (const row of packed) {
    if (row[3] === "decl") {
      const span = spans.get(row[5]);

      if (span) {
        row[6] = span[1];
        row[9] = span[2];
        row[10] = span[3];
        strings.set(row[5], span[1]);
      }

      else {
        needed.add(row[5]);
      }
    }

    if (row[3] === "call") {
      if (row[7] !== null) needed.add(row[7]);

      if (row[8] !== null) needed.add(row[8]);
    }
  }

  spans.clear();

  const missing = [...needed].filter((id) => !strings.has(id));

  if (missing.length > 0) {
    const dictionary = db
      .prepare<[string], { id: number; value: string }>(
        `
      SELECT id, value FROM fact_string
      WHERE id IN (SELECT value FROM json_each(?))
    `,
      )
      .all(JSON.stringify(missing));

    for (const entry of dictionary) strings.set(entry.id, entry.value);
  }

  packed.sort(
    (a, b) =>
      (order.get(a[1]) ?? 0) - (order.get(b[1]) ?? 0) ||
      a[2] - b[2] ||
      a[0] - b[0],
  );

  const calls = new Map<number, number[]>();
  const symbols = new Set<number>();

  for (const row of packed) {
    if (row[3] !== "call") continue;

    const lines = calls.get(row[1]) ?? [];
    lines.push(row[2]);
    calls.set(row[1], lines);

    if (row[8] !== null) symbols.add(row[8]);
  }

  // Для выбора вызывающего нужны только интервалы, содержащие вызовы.
  // Все дубликаты выбранного symbol остаются для прежнего выбора имени.
  for (const row of packed) {
    if (row[3] !== "decl" || row[9] === null || row[10] === null) continue;

    if (
      containsCall(
        calls.get(row[1]) ?? [],
        row[9],
        row[10],
      )
    ) {
      symbols.add(row[5]);
    }
  }

  const rows: ChainRow[] = [];

  for (const row of packed) {
    if (row[3] === "decl" && !symbols.has(row[5])) continue;

    const file = paths.get(row[1]);

    if (file === undefined) continue;

    rows.push({
      repo,
      file,
      line: row[2],
      role: row[3],
      name: row[4],
      symbol: row[3] === "decl" ? (strings.get(row[5]) ?? "") : "",
      originFile: row[7] === null ? null : (strings.get(row[7]) ?? null),
      originSymbol: row[8] === null ? null : (strings.get(row[8]) ?? null),
      originRepo: null,
      lineStart: row[9],
      lineEnd: row[10],
    });
  }

  return rows;
}

function containsCall(lines: number[], start: number, end: number): boolean {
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
