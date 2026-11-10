/** Проверенные исходники и диапазоны одной логической карточки. */
import type { DeclRow, QuerySource } from "../../../types.ts";
import { bindingRanges, type BindingFile } from "./bindings.ts";
import type { RepoSection } from "./repo.ts";
import {
  currentSourceFrame,
  sourceFileKey,
  withCardSources,
  type SourceFrame,
  type SourceRange,
} from "./source/context.ts";
import {
  currentDeclaration,
  readSourceFile,
  type CurrentDeclaration,
} from "./source/declaration.ts";

export {
  indexedDeclaration,
  parentDeclaration,
  sourceCovered,
  withCardSources,
  withIsolatedCardSources,
} from "./source/context.ts";

export { declarationEnd, declarationSignature } from "./source/declaration.ts";

export type SourceOptions = {
  exclude?: (target: Pick<DeclRow, "file" | "repo">) => boolean;
  omitted?: (
    row: Pick<DeclRow, "file" | "repo"> & { start?: number; end?: number },
    reason: "unavailable",
  ) => void;
};

type SourceBlock = {
  file: string;
  repo?: string;
  range: SourceRange;
  lines: string[];
};

function verifiedDeclaration(
  src: QuerySource,
  row: DeclRow,
  options: SourceOptions,
): CurrentDeclaration | undefined {
  if (!["function", "method", "class"].includes(row.fact.declKind ?? ""))
    return undefined;

  const current = currentDeclaration(src, row);

  if (!current) {
    options.omitted?.({ ...row, start: row.fact.line }, "unavailable");

    return undefined;
  }

  return current;
}

function sourceBlock(
  row: Pick<DeclRow, "file" | "repo">,
  lines: string[],
  range: SourceRange,
): SourceBlock {
  const { start, end } = range;

  return {
    file: row.file,
    repo: row.repo,
    range,
    lines: lines
      .slice(start - 1, end)
      .map((line, index) => `${start + index}  ${line}`),
  };
}

function appendSource(
  frame: SourceFrame,
  file: BindingFile,
  range: SourceRange,
): SourceBlock[] {
  const key = sourceFileKey(file);
  const previous = frame.shown.get(key) ?? [];
  const remaining = remainingRanges(range, previous);

  const blocks = remaining.map((part) =>
    sourceBlock(
      file,
      file.lines,
      part,
    ),
  );

  frame.shown.set(key, [...previous, ...remaining]);

  return blocks;
}

/** Проверенные диапазоны сохраняют снимок до выбора представления карточкой. */
function collectSources(
  src: QuerySource,
  rows: readonly (DeclRow | undefined)[],
  options: SourceOptions = {},
): SourceBlock[] {
  const frame = currentSourceFrame();

  if (!frame)
    return withCardSources(() =>
      collectSources(
        src,
        rows,
        options,
      ),
    );

  const unique = new Map<string, DeclRow>();

  for (const row of rows) {
    if (!row || options.exclude?.(row)) continue;

    unique.set(JSON.stringify([row.repo, row.file, row.fact.symbol]), row);
  }

  const blocks: SourceBlock[] = [];
  const contextual: DeclRow[] = [];
  const selected = [...unique.values()];

  selected.sort(
    (a, b) =>
      sourceFileKey(a).localeCompare(sourceFileKey(b)) ||
      (a.fact.span_start ?? 0) - (b.fact.span_start ?? 0) ||
      (b.fact.span_end ?? 0) - (a.fact.span_end ?? 0),
  );

  for (const row of selected) {
    const current = verifiedDeclaration(
      src,
      row,
      options,
    );

    const file = readSourceFile(src, row);

    if (!current || !file) continue;

    blocks.push(
      ...appendSource(
        frame,
        file,
        current,
      ),
    );

    contextual.push(row);
  }

  for (const row of contextual) {
    const bindings = bindingRanges(row, (target) =>
      options.exclude?.(target) ? undefined : readSourceFile(src, target),
    );

    for (const range of bindings) {
      if (options.exclude?.(range)) continue;

      const file = readSourceFile(src, range);

      if (!file) continue;

      blocks.push(
        ...appendSource(
          frame,
          file,
          range,
        ),
      );
    }
  }

  return blocks;
}

function remainingRanges(
  range: SourceRange,
  shown: readonly SourceRange[],
): SourceRange[] {
  let rest = [range];

  for (const previous of shown) {
    rest = rest.flatMap((part) => {
      if (previous.end < part.start || previous.start > part.end) return [part];

      const pieces: SourceRange[] = [];

      if (part.start < previous.start)
        pieces.push({ start: part.start, end: previous.start - 1 });

      if (previous.end < part.end)
        pieces.push({ start: previous.end + 1, end: part.end });

      return pieces;
    });
  }

  return rest;
}

/** Исходники входят в общую секцию снимка; каждая физическая строка отдельна. */
export function sourceSections(
  src: QuerySource,
  rows: readonly (DeclRow | undefined)[],
  options: SourceOptions = {},
): RepoSection[] {
  return collectSources(
    src,
    rows,
    options,
  ).map((block) => ({
    repo: block.repo,
    lines: [
      `source ${block.file}:${block.range.start}-${block.range.end}`,
      ...block.lines,
    ],
  }));
}
