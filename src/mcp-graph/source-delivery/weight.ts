/** Оценка памяти метаданных исходников для ограниченного кэша карточек. */
import type { SourceSpan } from "./types.ts";

export const UTF16_CHAR_BYTES = 2;
const SOURCE_SPAN_BYTES = 64;
const SOURCE_LINE_BYTES = 160;

export function sourceSpansWeight(sources: readonly SourceSpan[]): number {
  return sources.reduce(
    (total, span) =>
      total +
      SOURCE_SPAN_BYTES +
      span.lines.reduce(
        (size, source) =>
          size +
          SOURCE_LINE_BYTES +
          (source.absolute.length +
            source.file.length +
            (source.repo?.length ?? 0)) *
            UTF16_CHAR_BYTES,
        0,
      ),
    0,
  );
}
