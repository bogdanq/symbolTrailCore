/** Позиции строк и исходников строятся один раз для переносимых страниц текста. */
import type { SourceSpan } from "../../../../source-delivery/types.ts";

type SourceHeading = { line: number; text: string };

export type DeliveryPositions = {
  starts: Float64Array;
  numbered: Uint8Array;
  sources: readonly SourceHeading[];
  bytes: number;
};

const INDEX_BYTES = 128;
const SOURCE_HEADING_BYTES = 32;
const UTF16_CHAR_BYTES = 2;

export function indexDeliveryPositions(
  text: string,
  spans: readonly SourceSpan[] = [],
): DeliveryPositions {
  const starts = [0];
  const numbered: number[] = [];
  const sources: SourceHeading[] = [];
  let start = 0;
  let groupedSource: { indent: number; text: string } | undefined;

  for (;;) {
    const end = text.indexOf("\n", start);
    const line = text.slice(start, end < 0 ? undefined : end);

    numbered.push(/^\s*\d+  /.test(line) || /^\d+ /.test(line) ? 1 : 0);

    if (end < 0) break;

    const heading = line.trimStart();
    const indent = line.length - heading.length;

    if (heading.startsWith("[SOURCE] ")) {
      sources.push({
        line: starts.length,
        text: `source ${heading.slice(9)}`,
      });

      groupedSource = undefined;
    }

    else if (heading.startsWith("source ")) {
      sources.push({ line: starts.length, text: heading });

      groupedSource = /:\d+(?:-\d+)?\r?$/.test(heading)
        ? undefined
        : { indent, text: heading };
    }

    else if (groupedSource) {
      if (
        indent === groupedSource.indent + 2 &&
        /^\d+(?:-\d+)?$/.test(heading.trimEnd())
      ) {
        sources.push({
          line: starts.length,
          text: `${groupedSource.text}:${heading.trimEnd()}`,
        });
      }

      else if (heading && indent <= groupedSource.indent) {
        groupedSource = undefined;
      }
    }

    start = end + 1;
    starts.push(start);
  }

  const offsets = Float64Array.from(starts);
  const flags = Uint8Array.from(numbered);

  if (spans.length) {
    flags.fill(0);
    sources.length = 0;

    let group:
      | { key: string; start: number; end: number; heading: SourceHeading }
      | undefined;

    for (const span of spans) {
      if (!span.wholeLine || !span.lines.length) continue;

      const source = span.lines[0]!;
      const key = JSON.stringify([source.repo, source.absolute]);
      const line = lineAt(offsets, span.start);
      flags[line] = 1;

      if (!group || group.key !== key || source.line !== group.end + 1) {
        const heading = { line, text: "" };
        group = { key, start: source.line, end: source.line, heading };
        sources.push(heading);
      }

      group.end = source.line;
      group.heading.text = `source ${source.file}:${group.start}-${group.end}${source.repo ? ` repo ${source.repo}` : ""}`;
    }
  }

  const headingBytes = sources.reduce(
    (total, heading) =>
      total + SOURCE_HEADING_BYTES + heading.text.length * UTF16_CHAR_BYTES,
    0,
  );

  return {
    starts: offsets,
    numbered: flags,
    sources,
    bytes: INDEX_BYTES + offsets.byteLength + flags.byteLength + headingBytes,
  };
}

function lineAt(starts: Float64Array, offset: number): number {
  let low = 0;
  let high = starts.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (starts[middle]! <= offset) low = middle + 1;

    else high = middle;
  }

  return low - 1;
}

function sourceAt(sources: readonly SourceHeading[], line: number): string {
  let low = 0;
  let high = sources.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (sources[middle]!.line <= line) low = middle + 1;

    else high = middle;
  }

  return sources[low - 1]?.text ?? "";
}

export function deliveryPosition(
  index: DeliveryPositions,
  offset: number,
): string {
  const line = lineAt(index.starts, offset);
  const source = index.numbered[line] ? sourceAt(index.sources, line) : "";

  return `line ${line + 1} · column ${offset - index.starts[line]!}${source ? ` · ${source}` : ""}`;
}

/** Последний перевод строки до end без обратного сканирования длинной строки. */
export function newlineBefore(index: DeliveryPositions, end: number): number {
  // lastIndexOf("\n", end - 1) проверяет позицию 0 и при неположительном end.
  return index.starts[lineAt(index.starts, Math.max(1, end))]! - 1;
}
