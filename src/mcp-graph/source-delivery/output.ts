/** Метки добавляются после форматирования и снимаются до расчёта доставки. */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { SourceLine, SourceText } from "./types.ts";
import { unmarkSourceOutput, type OutputMark } from "./output/markers.ts";
import {
  snippetKey,
  snippetSpans,
  type SnippetPiece,
  type SnippetSite,
} from "./output/snippets.ts";

export type { SnippetPiece } from "./output/snippets.ts";

type Output = {
  prefix: string;
  marks: Map<string, number>;
  descriptors: OutputMark[];
  snippets: Map<string, readonly SnippetPiece[]>;
};

const outputs = new AsyncLocalStorage<Output>();

export function sourceOutputActive(): boolean {
  return outputs.getStore() !== undefined;
}

export function rememberSnippet(
  site: SnippetSite,
  pieces: readonly SnippetPiece[],
): void {
  outputs.getStore()?.snippets.set(snippetKey(site), pieces);
}

export function markSource(
  text: string,
  lines: readonly SourceLine[],
  wholeLine = false,
): string {
  const output = outputs.getStore();

  if (!output || !text || !lines.length) return text;

  const key = JSON.stringify([lines, wholeLine]);
  let id = output.marks.get(key);

  if (id === undefined) {
    id = output.descriptors.length;
    output.marks.set(key, id);
    output.descriptors.push({ kind: "source", lines, wholeLine });
  }

  return `${output.prefix}${id}+\0${text}${output.prefix}${id}-\0`;
}

/** Обрамляет диапазон, не превращая его заголовок в исходный код. */
export function markSourceSection(lines: string[]): string[] {
  return markSection(lines, "section");
}

/** Группа файла сохраняется и при полном покрытии её исходников. */
export function markFileSection(lines: string[]): string[] {
  return markSection(lines, "file");
}

function markSection(lines: string[], kind: "section" | "file"): string[] {
  const output = outputs.getStore();

  if (!output || !lines.length) return lines;

  if (kind === "file" && !lines.some((line) => line.includes(output.prefix)))
    return lines;

  const id = output.descriptors.length;
  output.descriptors.push({ kind });

  const result = [...lines];
  const last = result.length - 1;
  result[0] = `${output.prefix}${id}+\0${result[0]}`;
  result[last] = `${result[last]}${output.prefix}${id}-\0`;

  return result;
}

/** Преобразование next/more не должно захватывать завершающие служебные маркеры. */
export function mapSourceOutputLine(
  line: string,
  transform: (text: string) => string,
): string {
  const output = outputs.getStore();

  const suffix = output
    ? line.match(new RegExp(`(?:${output.prefix}\\d+-\\0)+$`))?.[0]
    : undefined;

  return suffix
    ? transform(line.slice(0, -suffix.length)) + suffix
    : transform(line);
}

/** Сопоставляются только сниппеты конкретных напечатанных мест одного файла. */
export function markSnippets(
  text: string,
  sites: readonly SnippetSite[],
): string {
  const output = outputs.getStore();

  if (!output) return text;

  const chunks: string[] = [];
  let at = 0;

  for (const part of snippetSpans(
    text,
    sites,
    output.snippets,
  )) {
    if (part.start < at) continue;

    chunks.push(text.slice(at, part.start));
    chunks.push(markSource(text.slice(part.start, part.end), part.lines));
    at = part.end;
  }

  chunks.push(text.slice(at));

  return chunks.join("");
}

export async function captureSourceOutput(
  run: () => Promise<{ text: string; tailLines: ReadonlySet<number> }>,
): Promise<SourceText> {
  const output: Output = {
    prefix: `\0st-${randomBytes(12).toString("hex")}:`,
    marks: new Map(),
    descriptors: [],
    snippets: new Map(),
  };

  const value = await outputs.run(output, run);

  return {
    ...unmarkSourceOutput(
      value.text,
      output.prefix,
      output.descriptors,
    ),
    tailLines: value.tailLines,
  };
}
