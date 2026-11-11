/** Покрытие исходников исключает уже показанные физические строки карточки. */
import type { BindingFile } from "../bindings.ts";
import {
  sourceFileKey,
  type SourceFrame,
  type SourceRange,
} from "./context.ts";

export type SourceBlock = {
  file: string;
  repo?: string;
  range: SourceRange;
  lines: string[];
};

function remainingRanges(
  range: SourceRange,
  shown: readonly SourceRange[],
): SourceRange[] {
  let rest = [range];

  for (const previous of shown) {
    rest = rest.flatMap((part) => {
      if (previous.end < part.start || previous.start > part.end) return [part];

      const pieces: SourceRange[] = [];

      if (part.start < previous.start)
        pieces.push({ start: part.start, end: previous.start - 1 });

      if (previous.end < part.end)
        pieces.push({ start: previous.end + 1, end: part.end });

      return pieces;
    });
  }

  return rest;
}

export function appendSource(
  frame: SourceFrame,
  file: BindingFile,
  range: SourceRange,
): SourceBlock[] {
  const key = sourceFileKey(file);
  const previous = frame.shown.get(key) ?? [];
  const remaining = remainingRanges(range, previous);

  const blocks = remaining.map((part) => ({
    file: file.file,
    repo: file.repo,
    range: part,
    lines: file.lines
      .slice(part.start - 1, part.end)
      .map((line, index) => `${part.start + index}  ${line}`),
  }));

  frame.shown.set(key, [...previous, ...remaining]);

  return blocks;
}
