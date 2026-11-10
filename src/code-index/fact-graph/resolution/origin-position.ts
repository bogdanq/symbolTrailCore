/** Координаты имени факта в исходнике с сохранением legacy-поиска по строкам. */
import { SourceLines } from "../../source-lines.ts";
import type { Fact } from "../model/types.ts";

const MEMBER_LOOKAHEAD_LINES = 4;

/** offset имени fact в исходнике (0-based). object.foo — точка на foo, не на object. */
export function identOffset(
  code: string,
  fact: Fact,
  starts: readonly number[] = lineStarts(code),
): number | undefined {
  if (fact.name_start != null || fact.name_end != null) {
    const start = fact.name_start;
    const end = fact.name_end;

    if (
      start == null ||
      end == null ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > code.length ||
      end <= start ||
      code.slice(start, end) !== fact.name
    )
      return undefined;

    return start;
  }

  const row = fact.line - 1;

  if (row < 0 || row >= starts.length) return undefined;

  const line0 = starts[row] ?? 0;
  const line1 = starts[row + 1] ?? code.length;
  const line = code.slice(line0, line1);

  const member = memberNameOffset(
    code,
    fact,
    starts,
    row,
  );

  if (member !== undefined) return member;

  let at = line.indexOf(fact.name);

  while (at >= 0) {
    const end = at + fact.name.length;

    if (
      (at === 0 || !isIdentifierChar(line.charCodeAt(at - 1))) &&
      (end === line.length || !isIdentifierChar(line.charCodeAt(end)))
    ) {
      // Прежний RegExp поглощал левый разделитель и проверял startsWith(name).
      // Сохраняем его смещение и для Unicode-имён с повторяющимся разделителем.
      const offset = at > 0 && line.startsWith(fact.name, at - 1) ? at - 1 : at;

      return line0 + offset;
    }

    if (at === line.length) break;

    at = line.indexOf(fact.name, at + 1);
  }

  return undefined;
}

export function lineStarts(code: string): number[] {
  return new SourceLines(code).starts;
}

function isIdentifierChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 95 ||
    code === 36
  );
}

function memberNameOffset(
  code: string,
  fact: Fact,
  starts: readonly number[],
  row: number,
): number | undefined {
  const line0 = starts[row] ?? 0;
  const line = code.slice(line0, starts[row + 1] ?? code.length);

  if (fact.object && fact.role !== "decl") {
    const dotted = `.${fact.name}`;
    const di = line.indexOf(dotted);

    if (di >= 0) return line0 + di + 1;

    for (let extra = 1; extra <= MEMBER_LOOKAHEAD_LINES; extra++) {
      const r = row + extra;

      if (r >= starts.length) break;

      const a = starts[r] ?? 0;
      const b = starts[r + 1] ?? code.length;
      const text = code.slice(a, b);
      const i = text.indexOf(dotted);

      if (i >= 0) return a + i + 1;
    }
  }

  return undefined;
}
