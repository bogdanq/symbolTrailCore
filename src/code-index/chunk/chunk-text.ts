/** Чистые преобразования текста чанка и тела для векторизации. */
import type { Fact } from "../fact-graph/model/types.ts";
import { CHUNK_TEXT_LIMIT } from "./embed.ts";

/** Строка для embed: префикс файла (+ inClass у method), затем body. Не колонка chunk.text. */
export function chunkVectorText(
  fileId: string,
  inClass: string | undefined,
  body: string,
): string {
  return inClass ? `${fileId}\n${inClass}\n${body}` : `${fileId}\n${body}`;
}

/**
 * Срез span класса без тел method, чей span целиком внутри класса.
 * Вырезает с конца, чтобы индексы не съехали. Не трогает chunk.text.
 */
export function classBodyWithoutMethods(
  source: string,
  classStart: number,
  classEnd: number,
  methodSpans: ReadonlyArray<{ span_start: number; span_end: number }>,
): string {
  const start = Math.max(0, classStart);
  const end = Math.max(start, Math.min(classEnd, source.length));
  let body = source.slice(start, end);

  const holes = methodSpans
    .filter(
      (m) =>
        m.span_start >= start && m.span_end <= end && m.span_start < m.span_end,
    )
    .map((m) => ({
      relStart: m.span_start - start,
      relEnd: m.span_end - start,
    }))
    .sort((a, b) => b.relStart - a.relStart);

  for (const h of holes) {
    body = body.slice(0, h.relStart) + body.slice(h.relEnd);
  }

  return body;
}

export function clipSlice(
  source: string,
  start: number,
  end: number,
): {
  text: string;
  span_start: number;
  span_end: number;
} {
  const span_start = Math.max(0, start);
  const span_end = Math.max(span_start, Math.min(end, source.length));
  const text = source.slice(span_start, span_end).slice(0, CHUNK_TEXT_LIMIT);

  return { text, span_start, span_end };
}

export function vectorBodyForDecl(
  source: string,
  fact: Fact,
  text: string,
  fileFacts: Fact[],
): string {
  if (
    fact.declKind === "class" &&
    fact.span_start != null &&
    fact.span_end != null
  ) {
    const methodSpans = fileFacts.flatMap((method) =>
      method.role === "decl" &&
      method.declKind === "method" &&
      method.span_start != null &&
      method.span_end != null
        ? [{ span_start: method.span_start, span_end: method.span_end }]
        : [],
    );

    return classBodyWithoutMethods(
      source,
      fact.span_start,
      fact.span_end,
      methodSpans,
    ).slice(0, CHUNK_TEXT_LIMIT);
  }

  return text;
}
