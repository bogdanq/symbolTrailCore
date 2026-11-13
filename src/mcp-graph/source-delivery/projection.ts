/** Проекция полного ответа на ещё не доставленные физические строки. */
import { sourceNotices } from "./notices.ts";
import { emptySourceSections } from "./sections.ts";
import { sourceTextLines, type SourceTextLine } from "./text-lines.ts";
import { type SourceLine, type SourceSpan, type SourceText } from "./types.ts";

function projectLine(
  line: SourceTextLine,
  outputOffset: number,
  covered: ReadonlySet<SourceSpan>,
) {
  const chunks: string[] = [];
  const sources: SourceSpan[] = [];
  let position = 0;
  let length = 0;
  let omit = false;

  for (const span of line.sources) {
    const before = line.text.slice(position, span.start - line.offset);
    chunks.push(before);
    length += before.length;

    if (covered.has(span)) {
      omit ||= span.wholeLine;
    }

    else {
      const text = line.text.slice(
        span.start - line.offset,
        span.end - line.offset,
      );

      chunks.push(text);

      sources.push({
        ...span,
        start: outputOffset + length,
        end: outputOffset + length + text.length,
      });

      length += text.length;
    }

    position = span.end - line.offset;
  }

  chunks.push(line.text.slice(position));

  const text = chunks.join("");

  return {
    text:
      line.sources.length && !sources.length && !omit ? text.trimEnd() : text,
    sources,
    omit,
  };
}

export function projectSources(
  card: SourceText,
  covered: (line: SourceLine) => boolean,
): SourceText {
  const output: string[] = [];
  const sources: SourceSpan[] = [];
  const tailLines = new Set<number>();

  const { covered: coveredSpans, insertions: notices } = sourceNotices(
    card,
    covered,
  );

  if (!coveredSpans.size) return card;

  const empty = emptySourceSections(card, coveredSpans);
  let noticeIndex = 0;
  let sectionIndex = 0;
  let outputOffset = 0;

  for (const line of sourceTextLines(card.text, card.sources)) {
    const projected = projectLine(
      line,
      outputOffset,
      coveredSpans,
    );

    while (
      sectionIndex < empty.length &&
      empty[sectionIndex].end <= line.offset
    )
      sectionIndex++;

    const hidden =
      sectionIndex < empty.length &&
      empty[sectionIndex].start < line.offset + line.text.length;

    if (!projected.omit && !hidden) {
      if (card.tailLines.has(line.index)) tailLines.add(output.length);

      output.push(projected.text);
      sources.push(...projected.sources);
      outputOffset += projected.text.length + 1;
    }

    while (
      noticeIndex < notices.length &&
      notices[noticeIndex].offset < line.offset + line.text.length + 1
    ) {
      for (const text of notices[noticeIndex].lines) {
        output.push(text);
        outputOffset += text.length + 1;
      }

      noticeIndex++;
    }
  }

  return { text: output.join("\n"), sources, tailLines };
}
