/** Сбор проверенных тел и контекста привязок с общим покрытием карточки. */
import type { DeclRow, QuerySource } from "../../../../types.ts";
import { bindingRanges } from "../bindings.ts";
import {
  currentSourceFrame,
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
  if (!["function", "method", "class"].includes(row.fact.declKind ?? ""))
    return undefined;

  const current = currentDeclaration(src, row);

  if (!current) {
    options.omitted?.({ ...row, start: row.fact.line }, "unavailable");

    return undefined;
  }

  return current;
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
  );

  return blocks;
}
