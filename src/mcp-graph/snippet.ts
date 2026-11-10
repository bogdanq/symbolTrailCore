/** Координаты и сниппеты исходника по file-map.absPath. */
import { byteOffsetToLine, spanToLineRange } from "../code-index/git";
import { absOf } from "./point";
import { readSource, sourceLinesAt } from "./source-read.ts";
import type { FileMap } from "./types";

export {
  sourceFingerprint,
  sourceLinesAt,
  sourceText,
  withSourceRead,
} from "./source-read.ts";

/** Смещение UTF-16 → строка и колонка от единицы; начала строк вычисляются один раз. */
export function sourcePosition(
  absPath: string,
  offset: number,
): { line: number; column: number } | undefined {
  const source = readSource(absPath);

  if (
    !source ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset >= source.text.length
  )
    return undefined;

  if (!source.starts) {
    source.starts = [0];

    for (const match of source.text.matchAll(/\n/g))
      source.starts.push(match.index + 1);
  }

  let low = 0;
  let high = source.starts.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (source.starts[middle]! <= offset) low = middle + 1;

    else high = middle;
  }

  return { line: low, column: offset - source.starts[low - 1]! + 1 };
}

/** Строка файла из кадра чтения. Повторный вызов не режет текст заново. */
export function sourceLineAt(
  absPath: string | null | undefined,
  line: number | undefined,
): string | undefined {
  if (line == null || line < 1) return undefined;

  const text = sourceLinesAt(absPath)?.[line - 1];

  return text === undefined ? undefined : text;
}

/** Whether 1-based `line` sits inside `[spanStart, spanEnd)` (JS-string index, same as graph). */
export function spanCoversLine(
  absPath: string | null,
  spanStart: number | undefined,
  spanEnd: number | undefined,
  line: number,
): boolean {
  if (!absPath || spanStart == null || spanEnd == null) return false;

  const src = readSource(absPath);

  if (!src) return false;

  const { lineStart, lineEnd } = spanToLineRange(
    src.text,
    spanStart,
    spanEnd,
  );

  return line >= lineStart && line <= lineEnd;
}

/** 1-based column of a JS-string offset (same index as `span_start`). */
function columnOfOffset(source: string, offset: number): number {
  const end = Math.max(0, Math.min(offset, source.length));
  const nl = source.lastIndexOf("\n", end - 1);

  return end - (nl + 1) + 1;
}

/**
 * 1-based column of the decl ident: `span_start` → колонка, затем имя на `fact.line`.
 * Нет исходника / span — `undefined` (caller не режет по column).
 */
export function identColumn(
  absPath: string | null,
  spanStart: number | undefined,
  name: string,
  factLine: number,
): number | undefined {
  if (!absPath || spanStart == null || factLine < 1) return undefined;

  const src = readSource(absPath);
  const lineText = src?.lines[factLine - 1];

  if (!src || lineText === undefined) return undefined;

  const spanLine = byteOffsetToLine(src.text, spanStart);

  const spanCol =
    spanLine === factLine ? columnOfOffset(src.text, spanStart) : undefined;

  const from = spanCol != null ? spanCol - 1 : 0;
  const idx = lineText.indexOf(name, Math.max(0, from));

  if (idx >= 0) return idx + 1;

  return spanCol;
}

export function attachFactSnippets(
  rows: { file: string; line?: number; snippet?: string }[],
  fileMap: FileMap,
  include?: string[],
): void {
  if (!include?.includes("snippet")) return;

  for (const row of rows) {
    if (row.snippet !== undefined) continue;

    const text = sourceLineAt(absOf(fileMap, row.file), row.line);

    if (text !== undefined) row.snippet = text;
  }
}
