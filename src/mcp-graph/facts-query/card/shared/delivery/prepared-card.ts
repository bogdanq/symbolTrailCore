/** Полный текст карточки и версии, необходимые для проверки продолжения. */
import { createHash } from "node:crypto";
import { answerView } from "../../../../answer-context.ts";
import type { QuerySource } from "../../../../types.ts";
import {
  sourceFileKey,
  type SourceSpan,
  type SourceText,
} from "../../../../source-delivery/types.ts";
import { deliveryContent, type DeliveryContent } from "./content.ts";

export type PreparedCard = SourceText & {
  sourceRevision: string;
  query: string;
  hash: string;
  content: DeliveryContent;
};

function sourceVersions(sources: readonly SourceSpan[]): string {
  if (!sources.length) return "";

  const files = new Map<string, string>();

  for (const span of sources) {
    for (const source of span.lines)
      files.set(sourceFileKey(source), source.hash);
  }

  return JSON.stringify([...files]);
}

export function prepareCard(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
  source: SourceText,
): PreparedCard {
  const { text, tailLines, sources, sections = [], files = [] } = source;

  return {
    text,
    sources,
    sections,
    files,
    tailLines,
    sourceRevision: sources.length
      ? createHash("sha256").update(sourceVersions(sources)).digest("hex")
      : "",
    query: answerView(
      src,
      method,
      args,
    ),
    hash: createHash("sha256")
      .update(text)
      .update(JSON.stringify([...tailLines]))
      .digest("hex"),
    content: deliveryContent(
      text,
      tailLines,
      sources,
    ),
  };
}
