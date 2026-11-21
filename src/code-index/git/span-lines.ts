/**
 * span_start / span_end → 1-based строки.
 * Tree-sitter `startIndex` стыкован эмпирически: это индекс JS-строки (UTF-16),
 * не UTF-8 байт. Считать `\n` в той же системе, что оффсет.
 */

type LineRange = { lineStart: number; lineEnd: number };

function lineOfString(source: string, offset: number): number {
  const end = Math.max(0, Math.min(offset, source.length));
  let line = 1;

  for (let i = 0; i < end; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }

  return line;
}

function lineOfUtf8Bytes(source: Buffer, offset: number): number {
  const end = Math.max(0, Math.min(offset, source.length));
  let line = 1;

  for (let i = 0; i < end; i++) {
    if (source[i] === 10) line++;
  }

  return line;
}

/** 1-based строка оффсета в том же документе, что `extractFacts`. */
export function byteOffsetToLine(
  source: Buffer | string,
  offset: number,
): number {
  return typeof source === "string"
    ? lineOfString(source, offset)
    : lineOfUtf8Bytes(source, offset);
}

/** Inclusive 1-based `[lineStart, lineEnd]` для полуинтервала `[spanStart, spanEnd)`. */
export function spanToLineRange(
  source: Buffer | string,
  spanStart: number,
  spanEnd: number,
): LineRange {
  const lineStart = byteOffsetToLine(source, spanStart);
  const last = spanEnd > spanStart ? spanEnd - 1 : spanStart;
  const lineEnd = byteOffsetToLine(source, last);

  return { lineStart, lineEnd };
}
