import { extractFacts } from "../../../../../code-index/lang/index.ts";
import { cardCache } from "../../../../cache/card-cache.ts";
import type { Fact } from "../../../../../code-index/fact-graph/index.ts";
import { asIndex, graphsForRepo } from "../../../../load.ts";
import { absOf } from "../../../../point.ts";
import { sourcePosition } from "../../../../snippet.ts";
import { readSource } from "../../../../source-read.ts";
import { declRangesOfFile } from "../../../../store/index.ts";
import type { DeclRow, QuerySource } from "../../../../types.ts";
import type { BindingFile } from "../bindings.ts";
import { oneLine } from "../lines.ts";
import {
  currentSourceFrame,
  sourceFileKey,
  type SourceRange,
} from "./context.ts";

const HEADER_CHARS = 240;

export type CurrentDeclaration = SourceRange & { lines: string[]; fact: Fact };

/** Между запросами сохраняются только чистые факты, без AST, графа и базы. */
const PARSED_CACHE_BYTES = 32 * 1024 * 1024;
const PARSED_CACHE_TTL_MS = 120_000;
const FACT_OBJECT_BYTES = 128;
const DECLARATION_ENTRY_BYTES = 64;
const CACHE_ENTRY_BYTES = 256;
const UTF16_CHAR_BYTES = 2;

type ParsedSource = {
  textChars: number;
  facts: Fact[];
  declarations: Map<string, Fact>;
};

const parsedSources = cardCache.namespace<ParsedSource>("parsed-sources", {
  ttlMs: PARSED_CACHE_TTL_MS,
  maxEntryBytes: PARSED_CACHE_BYTES,
  weight: parsedWeight,
});

function parsedWeight(key: string, parsed: ParsedSource): number {
  // Текст учтён консервативно, хотя запись кэша не удерживает его отдельно.
  const minimum =
    (key.length + parsed.textChars) * UTF16_CHAR_BYTES +
    parsed.facts.length * FACT_OBJECT_BYTES +
    parsed.declarations.size * DECLARATION_ENTRY_BYTES +
    CACHE_ENTRY_BYTES;

  if (minimum >= PARSED_CACHE_BYTES) return minimum;

  return minimum + JSON.stringify(parsed.facts).length * UTF16_CHAR_BYTES;
}

function parsedSourceFacts(
  file: string,
  source: { text: string; hash: string },
): ParsedSource {
  const { text, hash } = source;
  const key = JSON.stringify([file, hash]);
  const cached = parsedSources.get(key);

  if (cached.hit) return cached.value;

  const facts = extractFacts(text, file).facts;
  const declarations = new Map<string, Fact>();

  for (const fact of facts) {
    if (fact.role === "decl") declarations.set(fact.symbol, fact);
  }

  const parsed = { textChars: text.length, facts, declarations };

  if (text.length * UTF16_CHAR_BYTES < PARSED_CACHE_BYTES) {
    parsedSources.set(key, parsed);
  }

  return parsed;
}

export function readSourceFile(
  src: QuerySource,
  row: Pick<DeclRow, "file" | "repo">,
): BindingFile | undefined {
  const key = sourceFileKey(row);
  const frame = currentSourceFrame();
  const files = frame?.files.get(src);
  const cached = files?.get(key);

  if (cached) {
    // Повторное использование файла тоже относится к зависимостям текущей карточки.
    readSource(cached.absolute);

    return cached;
  }

  const graphs = graphsForRepo(asIndex(src), row.repo).filter(
    (graph) => graph.fileMap[row.file],
  );

  if (graphs.length !== 1) return undefined;

  const graph = graphs[0];
  const absolute = absOf(graph.fileMap, row.file);

  if (!absolute) return undefined;

  const source = readSource(absolute);

  if (!source) return undefined;

  const { facts, declarations } = parsedSourceFacts(row.file, source);

  const current: BindingFile = {
    file: row.file,
    repo: graph.repo ?? row.repo,
    absolute,
    graph,
    text: source.text,
    lines: source.lines,
    facts,
    declarations,
  };

  if (frame) {
    const sourceFiles = files ?? new Map<string, BindingFile>();

    sourceFiles.set(key, current);
    frame.files.set(src, sourceFiles);
  }

  return current;
}

/** Совпадения имени недостаточно: проверяем символ и обе границы текущего объявления. */
export function currentDeclaration(
  src: QuerySource,
  row: DeclRow,
): CurrentDeclaration | undefined {
  const { fact } = row;
  const { span_start: startOffset, span_end: endOffset } = fact;

  if (
    startOffset == null ||
    endOffset == null ||
    !Number.isInteger(startOffset) ||
    !Number.isInteger(endOffset) ||
    startOffset < 0 ||
    endOffset <= startOffset
  )
    return undefined;

  const current = readSourceFile(src, row);

  if (!current || endOffset > current.text.length) return undefined;

  const actual = current.declarations.get(fact.symbol);

  if (
    !actual ||
    actual.name !== fact.name ||
    actual.line !== fact.line ||
    actual.span_start !== startOffset ||
    actual.span_end !== endOffset
  )
    return undefined;

  const start = sourcePosition(current.absolute, startOffset)?.line;
  const end = sourcePosition(current.absolute, endOffset - 1)?.line;

  if (start == null || end == null) return undefined;

  return { lines: current.lines, start, end, fact: actual };
}

export function declarationEnd(
  src: QuerySource,
  row: DeclRow,
): number | undefined {
  const current = currentDeclaration(src, row);

  if (current) return current.end;

  const graphs = graphsForRepo(asIndex(src), row.repo).filter(
    (graph) => graph.fileMap[row.file],
  );

  if (graphs.length !== 1) return undefined;

  const range = declRangesOfFile(graphs[0], row.file).get(row.fact.symbol);

  return range?.file === row.file && range.line_end >= row.fact.line
    ? range.line_end
    : undefined;
}

export function declarationSignature(src: QuerySource, row: DeclRow): string {
  const signature =
    currentDeclaration(src, row)?.fact.signature ?? row.fact.signature;

  const text = signature === undefined ? "" : oneLine(signature);

  return text.length > HEADER_CHARS ? `${text.slice(0, HEADER_CHARS)}…` : text;
}
