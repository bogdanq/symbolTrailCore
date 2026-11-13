/** Пустые диапазоны удаляются с заголовками; файловые группы сохраняются. */
import type { Interval, SourceSpan, SourceText } from "./types.ts";

function hasSource(section: Interval, sources: readonly SourceSpan[]): boolean {
  let low = 0;
  let high = sources.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (sources[middle].start < section.start) low = middle + 1;

    else high = middle;
  }

  return low < sources.length && sources[low].start < section.end;
}

export function emptySourceSections(
  card: SourceText,
  covered: ReadonlySet<SourceSpan>,
): Interval[] {
  const remaining = card.sources.filter((span) => !covered.has(span));

  const empty = (card.sections ?? [])
    .filter(
      (section) =>
        hasSource(section, card.sources) && !hasSource(section, remaining),
    )
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: Interval[] = [];

  for (const section of empty) {
    const previous = merged[merged.length - 1];

    if (previous && section.start <= previous.end)
      previous.end = Math.max(previous.end, section.end);

    else merged.push({ ...section });
  }

  return merged;
}
