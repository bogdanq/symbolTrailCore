/** Последовательный обход строк карточки с их позициями и исходными фрагментами. */
import type { SourceSpan } from "./types.ts";

export type SourceTextLine = {
  text: string;
  index: number;
  offset: number;
  sources: readonly SourceSpan[];
};

export function* sourceTextLines(
  text: string,
  sources: readonly SourceSpan[],
): IterableIterator<SourceTextLine> {
  let sourceIndex = 0;
  let offset = 0;

  for (const [index, line] of text.split("\n").entries()) {
    const firstSource = sourceIndex;

    while (
      sourceIndex < sources.length &&
      sources[sourceIndex].start < offset + line.length + 1
    )
      sourceIndex++;

    yield {
      text: line,
      index,
      offset,
      sources: sources.slice(firstSource, sourceIndex),
    };

    offset += line.length + 1;
  }
}
