import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { ChainRow } from "../src/api/chain/types.ts";

type PackedRow = [
  fileId: number,
  line: number,
  role: "decl" | "call" | "ref",
  name: string,
  symbolId: number,
  originFileId: number | null,
  originSymbolId: number | null,
  originRepo: string | null,
];

export function readSymbolGraphRows(db: IndexDb, repo: string): ChainRow[] {
  const files = db
    .prepare<[string], { id: number; file: string }>(
      "SELECT id, file FROM fact_file WHERE repo = ? ORDER BY file",
    )
    .all(repo);

  const paths = new Map(files.map((file) => [file.id, file.file]));

  // Числовые адреса не копируют длинные строки символов для каждого места использования.
  const packed = db
    .prepare<[string], PackedRow>(
      `
    SELECT f.file_id, f.line, f.role,
      CASE WHEN f.role = 'decl' THEN f.name ELSE '' END,
      f.symbol_id, f.origin_file_id, f.origin_symbol_id, f.origin_repo
    FROM fact_file ff CROSS JOIN fact_data f
    WHERE ff.repo = ? AND f.repo = ff.repo AND f.file_id = ff.id
      AND (f.role = 'decl' OR (
        (f.role = 'call' OR (f.role = 'ref' AND f.access = 'read'))
        AND f.origin_symbol_id IS NOT NULL
      ))
    ORDER BY ff.file, f.line, f.id
  `,
    )
    .raw()
    .all(repo);

  const needed = new Set<number>();

  for (const row of packed) {
    if (row[2] === "decl") needed.add(row[4]);

    else {
      if (row[5] !== null) needed.add(row[5]);

      if (row[6] !== null) needed.add(row[6]);
    }
  }

  const dictionary = db
    .prepare<[string], { id: number; value: string }>(
      "SELECT id, value FROM fact_string WHERE id IN (SELECT value FROM json_each(?))",
    )
    .all(JSON.stringify([...needed]));

  const strings = new Map(dictionary.map((entry) => [entry.id, entry.value]));

  const declarations = db
    .prepare<
      [string],
      { symbol: string; line_start: number | null; line_end: number | null }
    >("SELECT symbol, line_start, line_end FROM decl_line WHERE repo = ?")
    .all(repo);

  const spans = new Map(declarations.map((decl) => [decl.symbol, decl]));
  const rows: ChainRow[] = [];

  for (const row of packed) {
    const symbol = row[2] === "decl" ? (strings.get(row[4]) ?? "") : "";
    const originSymbol = row[6] === null ? null : (strings.get(row[6]) ?? null);

    if (row[2] !== "decl" && !originSymbol) continue;

    const span = row[2] === "decl" ? spans.get(symbol) : undefined;

    rows.push({
      repo,
      file: paths.get(row[0]) ?? "",
      line: row[1],
      role: row[2],
      name: row[3],
      symbol,
      originFile: row[5] === null ? null : (strings.get(row[5]) ?? null),
      originSymbol,
      originRepo: row[7],
      lineStart: span?.line_start ?? null,
      lineEnd: span?.line_end ?? null,
      ...(row[2] === "ref" ? { access: "read" as const } : {}),
    });
  }

  return rows;
}
