import type { IndexDb } from "../../../src/sqlite/open.ts";
import { isDeclKind, type ChainRow } from "../src/api/chain/types.ts";
import { graphUsage, readFactStrings } from "./sql-util.ts";

type PackedRow = [
  fileId: number,
  line: number,
  role: ChainRow["role"],
  name: string,
  symbolId: number,
  originFileId: number | null,
  originSymbolId: number | null,
  originRepo: string | null,
  declKind: string | null,
  parentId: number | null,
  start: number | null,
  end: number | null,
  initializedById: number | null,
  bindingId: number | null,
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
    SELECT f.file_id, f.line, f.role, f.name,
      f.symbol_id, f.origin_file_id, f.origin_symbol_id, f.origin_repo,
      f.decl_kind, f.parent_id,
      CASE WHEN f.role = 'decl' THEN d.span_start
        ELSE COALESCE(f.call_start, f.name_start) END, d.span_end,
      CASE WHEN COALESCE(f.initialized_by_repo, f.repo) = ff.repo THEN f.initialized_by_id END,
      CASE WHEN COALESCE(f.binding_repo, f.repo) = ff.repo THEN f.binding_symbol_id END
    FROM fact_file ff CROSS JOIN fact_data f
    LEFT JOIN decl d ON d.fact_id = f.id
    WHERE ff.repo = ? AND f.repo = ff.repo AND f.file_id = ff.id
      AND (f.role = 'decl' OR (
        ${graphUsage("f")}
        AND (f.origin_symbol_id IS NOT NULL OR f.binding_symbol_id IS NOT NULL)
      ))
    ORDER BY ff.file, f.line, f.id
  `,
    )
    .raw()
    .all(repo);

  const needed = new Set<number>();
  const results = new Set<number>();

  for (const [
    ,
    ,
    role,
    ,
    symbolId,
    originFileId,
    originSymbolId,
    ,
    ,
    parentId,
    ,
    ,
    initializedById,
  ] of packed) {
    if (role === "decl") {
      needed.add(symbolId);

      if (initializedById !== null) results.add(symbolId);

      if (parentId !== null) needed.add(parentId);
    }

    else {
      if (originFileId !== null) needed.add(originFileId);

      if (originSymbolId !== null) needed.add(originSymbolId);
    }
  }

  const strings = readFactStrings(db, needed);

  const declarations = db
    .prepare<
      [string],
      { symbol: string; line_start: number | null; line_end: number | null }
    >("SELECT symbol, line_start, line_end FROM decl_line WHERE repo = ?")
    .all(repo);

  const spans = new Map(declarations.map((decl) => [decl.symbol, decl]));
  const rows: ChainRow[] = [];

  for (const [
    fileId,
    line,
    role,
    name,
    symbolId,
    originFileId,
    originSymbolId,
    originRepo,
    declKind,
    parentId,
    start,
    end,
    initializedById,
    bindingId,
  ] of packed) {
    const symbol = role === "decl" ? (strings.get(symbolId) ?? "") : "";

    const originSymbol =
      originSymbolId === null ? null : (strings.get(originSymbolId) ?? null);

    const initializedBy =
      initializedById === null ? undefined : strings.get(initializedById);

    const resultBinding =
      bindingId !== null && results.has(bindingId)
        ? strings.get(bindingId)
        : undefined;

    if (role !== "decl" && !originSymbol && !resultBinding) continue;

    const span = role === "decl" ? spans.get(symbol) : undefined;
    const parent = parentId === null ? undefined : strings.get(parentId);

    rows.push({
      repo,
      file: paths.get(fileId) ?? "",
      line,
      role,
      name,
      symbol,
      originFile:
        originFileId === null ? null : (strings.get(originFileId) ?? null),
      originSymbol,
      originRepo,
      lineStart: span?.line_start ?? null,
      lineEnd: span?.line_end ?? null,
      ...(role === "ref" ? { access: "read" as const } : {}),
      ...(isDeclKind(declKind) ? { declKind } : {}),
      ...(parent === undefined ? {} : { parent }),
      ...(initializedBy === undefined ? {} : { initializedBy }),
      ...(resultBinding === undefined ? {} : { resultBinding }),
      ...(start === null
        ? {}
        : role === "decl"
          ? { span_start: start }
          : { name_start: start }),
      ...(end === null ? {} : { span_end: end }),
    });
  }

  return rows;
}
