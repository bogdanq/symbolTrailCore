/** Координаты вызовов и объявлений в текущем исходнике. */
import {
  identColumn,
  sourceLineAt,
  sourcePosition,
  sourceText,
} from "../../../snippet.ts";
import { absOf } from "../../../point.ts";
import { asIndex } from "../../../load.ts";
import { graphForRow } from "../../shared.ts";
import type { DeclRow, FactSite, QuerySource } from "../../../types.ts";

export type CallSiteRow = Pick<
  FactSite,
  | "file"
  | "repo"
  | "line"
  | "name"
  | "name_start"
  | "name_end"
  | "call_start"
  | "call_end"
>;

type CallSiteView = {
  line?: number;
  column?: number;
};

/** Диапазон имени ref/type не требует диапазона вызова и не заменяется поиском по тексту. */
function nameSiteView(
  src: QuerySource,
  row: CallSiteRow,
  outerEnd?: number,
): CallSiteView | undefined {
  const { name_start: start, name_end: end } = row;

  if (start == null && end == null) return undefined;

  if (
    start == null ||
    end == null ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start
  )
    return {};

  const graph = graphForRow(asIndex(src), row);
  const absolute = absOf(graph.fileMap, row.file);
  const source = sourceText(absolute);

  if (
    !absolute ||
    source == null ||
    (outerEnd ?? end) > source.length ||
    source.slice(start, end) !== row.name
  )
    return {};

  return sourcePosition(absolute, start);
}

/** При наличии диапазона вызова первое текстовое совпадение имени не подставляется. */
export function callSiteView(
  src: QuerySource,
  row: CallSiteRow,
): CallSiteView | undefined {
  const {
    name_start: start,
    name_end: end,
    call_start: callStart,
    call_end: callEnd,
  } = row;

  if ([start, end, callStart, callEnd].every((offset) => offset == null))
    return undefined;

  if (
    start == null ||
    end == null ||
    callStart == null ||
    callEnd == null ||
    !Number.isInteger(callStart) ||
    !Number.isInteger(callEnd) ||
    callStart < 0 ||
    start < callStart ||
    callEnd < end
  )
    return {};

  return nameSiteView(
    src,
    row,
    callEnd,
  );
}

/** 1-based колонка ident на строке исходника. Нет файла или имени — undefined. */

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Колонки (1-based) ident `name` на строке. */
function identColumns(line: string, name: string): number[] {
  if (!name) return [];

  const re = new RegExp(`(?<![\\w$])${escapeRe(name)}(?![\\w$])`, "g");
  const out: number[] = [];

  for (const match of line.matchAll(re)) {
    if (match.index != null) out.push(match.index + 1);
  }

  return out;
}

/**
 * Одно вхождение — его колонка.
 * `object` задан и имён несколько — `.name`, слева от точки текст без `()` кончается на `object`.
 * Иначе первое вхождение.
 */
function identColumnOnLine(
  line: string,
  name: string,
  object?: string,
): number | undefined {
  const cols = identColumns(line, name);

  if (cols.length === 0) return undefined;

  if (cols.length === 1) return cols[0];

  if (object) {
    const hit = cols.find((col) => {
      const idx = col - 1;

      if (line[idx - 1] !== ".") return false;

      const left = line.slice(0, idx - 1).replace(/[()]/g, "");

      return left.endsWith(object);
    });

    if (hit != null) return hit;
  }

  return cols[0];
}

function sourceLine(
  src: QuerySource,
  file: string,
  line: number,
  repo?: string,
): string | undefined {
  const graph = graphForRow(asIndex(src), { file, repo });

  return sourceLineAt(absOf(graph.fileMap, file), line);
}

export function positionOf(
  src: QuerySource,
  row: CallSiteRow & { object?: string },
): { line?: number; column?: number } {
  const call =
    row.call_start != null || row.call_end != null
      ? callSiteView(src, row)
      : nameSiteView(src, row);

  if (call) return { line: call.line ?? row.line, column: call.column };

  if (row.line == null || row.line < 1 || !row.name) return { line: row.line };

  const text = sourceLine(
    src,
    row.file,
    row.line,
    row.repo,
  );

  return {
    line: row.line,
    column:
      text == null
        ? undefined
        : identColumnOnLine(
            text,
            row.name,
            row.object,
          ),
  };
}

export function columnOf(
  src: QuerySource,
  row: CallSiteRow & { object?: string },
): number | undefined {
  const position = positionOf(src, row);

  return position.line === row.line ? position.column : undefined;
}

/** Индексный span различает одноимённые объявления на одной строке. */
export function declarationColumn(
  src: QuerySource,
  row: DeclRow,
): number | undefined {
  const { fact, file, repo } = row;

  if (fact.name_start != null || fact.span_start == null)
    return columnOf(src, { ...fact, file, repo });

  const graph = graphForRow(asIndex(src), row);

  const column = identColumn(
    absOf(graph.fileMap, file),
    fact.span_start,
    fact.name,
    fact.line,
  );

  const line = sourceLine(
    src,
    file,
    fact.line,
    repo,
  );

  if (column != null && line?.startsWith(fact.name, column - 1)) return column;

  return columnOf(src, { ...fact, file, repo });
}

export function formatLoc(
  file: string,
  line: number | string,
  column?: number,
  endLine?: number,
): string {
  return `${file}:${formatLine(
    line,
    column,
    endLine,
  )}`;
}

export function formatLine(
  line: number | string,
  column?: number,
  endLine?: number,
): string {
  const start = column != null ? `${line}:${column}` : `${line}`;

  return typeof line === "number" && endLine != null && endLine > line
    ? `${start}-${endLine}`
    : start;
}
