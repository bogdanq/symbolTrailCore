/** Отсортированные непересекающиеся полуоткрытые диапазоны. */
import type { Interval } from "./types.ts";

export function covers(ranges: readonly Interval[], range: Interval): boolean {
  let low = 0;
  let high = ranges.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (ranges[middle].start <= range.start) low = middle + 1;

    else high = middle;
  }

  return low > 0 && ranges[low - 1].end >= range.end;
}

export function includeRange(
  ranges: readonly Interval[],
  range: Interval,
): Interval[] {
  const result: Interval[] = [];
  let next = { ...range };

  for (const previous of ranges) {
    if (previous.end < next.start) result.push(previous);

    else if (next.end < previous.start) {
      result.push(next);
      next = previous;
    }

    else {
      next = {
        start: Math.min(previous.start, next.start),
        end: Math.max(previous.end, next.end),
      };
    }
  }

  result.push(next);

  return result;
}
