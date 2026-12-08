/** Сбор проверенных тел и контекста привязок с общим покрытием карточки. */
import { sourcePosition } from "../../../../snippet.ts";
import type { DeclRow, FactSite, QuerySource } from "../../../../types.ts";
import { bindingRanges } from "../bindings.ts";
import { positionOf } from "../column.ts";
import {
  currentSourceFrame,
  sourceCovered,
  sourceFileKey,
  withCardSources,
  type SourceFrame,
} from "./context.ts";
import { appendSource, type SourceBlock } from "./coverage.ts";
import {
  currentDeclaration,
  readSourceFile,
  type CurrentDeclaration,
} from "./declaration.ts";

export type SourceOptions = {
  includeDeclaration?: DeclRow;
  callSites?: readonly FactSite[];
  rankDeclaration?: (row: DeclRow) => number;
  rankFile?: (file: Pick<DeclRow, "file" | "repo">) => number;
  exclude?: (target: Pick<DeclRow, "file" | "repo">) => boolean;
  omitted?: (
    row: Pick<DeclRow, "file" | "repo"> & { start?: number; end?: number },
    reason: "unavailable",
  ) => void;
};

function verifiedDeclaration(
  src: QuerySource,
  row: DeclRow,
  options: SourceOptions,
): CurrentDeclaration | undefined {
  if (
    row !== options.includeDeclaration &&
    !["function", "method", "class"].includes(row.fact.declKind ?? "")
  )
    return undefined;

  const current = currentDeclaration(src, row);

  if (!current) {
    options.omitted?.({ ...row, start: row.fact.line }, "unavailable");

    return undefined;
  }

  return current;
}

/** Место без тела родителя использует тот же учёт строк, что и определения. */
function collectCallSources(
  src: QuerySource,
  sites: readonly FactSite[],
  frame: SourceFrame,
): SourceBlock[] {
  const blocks: SourceBlock[] = [];

  for (const site of sites) {
    if (site.role !== "call" || sourceCovered(site)) continue;

    const position = positionOf(src, site);

    if (position.line == null || position.column == null) continue;

    const file = readSourceFile(src, site);

    if (!file) continue;

    const start =
      site.call_start == null
        ? undefined
        : sourcePosition(file.absolute, site.call_start)?.line;

    const end =
      site.call_end == null
        ? undefined
        : sourcePosition(file.absolute, site.call_end - 1)?.line;

    blocks.push(
      ...appendSource(
        frame,
        file,
        { start: start ?? position.line, end: end ?? position.line },
      ),
    );
  }

  return blocks;
}

function selectedDeclarations(
  rows: readonly (DeclRow | undefined)[],
  options: SourceOptions,
): DeclRow[] {
  const unique = new Map<string, DeclRow>();

  for (const row of rows) {
    if (!row || options.exclude?.(row)) continue;

    unique.set(JSON.stringify([row.repo, row.file, row.fact.symbol]), row);
  }

  return [...unique.values()].sort(
    (a, b) =>
      (options.rankDeclaration?.(a) ?? 0) -
        (options.rankDeclaration?.(b) ?? 0) ||
      sourceFileKey(a).localeCompare(sourceFileKey(b)) ||
      (a.fact.span_start ?? 0) - (b.fact.span_start ?? 0) ||
      (b.fact.span_end ?? 0) - (a.fact.span_end ?? 0),
  );
}

function collectBindingSources(
  src: QuerySource,
  rows: readonly DeclRow[],
  frame: SourceFrame,
  options: SourceOptions,
): SourceBlock[] {
  const blocks: SourceBlock[] = [];

  for (const row of rows) {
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

/** Все тела учитываются до привязок, чтобы контекст не менял порядок покрытия. */
export function collectSources(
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

  const blocks: SourceBlock[] = [];
  const contextual: DeclRow[] = [];

  for (const row of selectedDeclarations(rows, options)) {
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

  blocks.push(
    ...collectBindingSources(
      src,
      contextual,
      frame,
      options,
    ),
    ...collectCallSources(
      src,
      options.callSites ?? [],
      frame,
    ),
  );

  return blocks;
}
