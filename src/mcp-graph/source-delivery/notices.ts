/** Метка относится только к текущей файловой группе и не повторяет её путь. */
import { includeRange } from "./ranges.ts";
import type { Interval, SourceLine, SourceSpan, SourceText } from "./types.ts";

type Insertion = { offset: number; lines: string[] };

function notice(ranges: readonly Interval[]): string {
  const locations = ranges
    .map(({ start, end }) =>
      end === start + 1 ? String(start) : `${start}-${end - 1}`,
    )
    .join(",");

  return `context already delivered ${locations}`;
}

export function sourceNotices(
  card: SourceText,
  covered: (line: SourceLine) => boolean,
): { covered: ReadonlySet<SourceSpan>; insertions: Insertion[] } {
  const omitted = new Set<SourceSpan>();
  const insertions: Insertion[] = [];
  let sourceIndex = 0;

  for (const file of card.files ?? []) {
    while (
      sourceIndex < card.sources.length &&
      card.sources[sourceIndex].start < file.start
    )
      sourceIndex++;

    let ranges: readonly Interval[] = [];

    while (
      sourceIndex < card.sources.length &&
      card.sources[sourceIndex].start < file.end
    ) {
      const span = card.sources[sourceIndex++];

      if (span.end > file.end || !span.lines.every(covered)) continue;

      omitted.add(span);

      for (const source of span.lines) {
        ranges = includeRange(ranges, {
          start: source.line,
          end: source.line + 1,
        });
      }
    }

    if (!ranges.length) continue;

    const start = card.text.lastIndexOf("\n", file.start - 1) + 1;
    const newline = card.text.indexOf("\n", file.start);
    const heading = card.text.slice(start, newline < 0 ? file.end : newline);
    const pad = heading.match(/^ */)?.[0] ?? "";
    insertions.push({ offset: file.end, lines: [`${pad} ${notice(ranges)}`] });
  }

  return { covered: omitted, insertions };
}
