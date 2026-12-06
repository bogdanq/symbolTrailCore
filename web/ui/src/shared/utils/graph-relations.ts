import { isFiniteNumber } from "@/api/common/handlers";
import type { ChainRow } from "@/api/chain/types";

export type UseRole = Exclude<ChainRow["role"], "decl">;

type DeclarationsByFile = ReadonlyMap<string, readonly ChainRow[]>;

function fileKey(row: ChainRow): string {
  return `${row.repo}\0${row.file}`;
}

export function indexDeclarations(rows: readonly ChainRow[]) {
  const bySymbol = new Map<string, ChainRow>();
  const byFile = new Map<string, ChainRow[]>();

  for (const row of rows) {
    if (row.role !== "decl") continue;

    if (!bySymbol.has(row.symbol)) bySymbol.set(row.symbol, row);

    const key = fileKey(row);
    const declarations = byFile.get(key) ?? [];
    declarations.push(row);
    byFile.set(key, declarations);
  }

  return { bySymbol, byFile };
}

export function isGraphUse(
  row: ChainRow,
): row is ChainRow & { role: UseRole; originSymbol: string } {
  if (row.originSymbol === null || row.originSymbol === "") {
    return false;
  }

  if (row.role === "call") {
    return true;
  }

  if (row.role === "type") return row.originFile !== null;

  return row.role === "ref" && row.access === "read";
}

export function declarationAt(
  byFile: DeclarationsByFile,
  row: ChainRow,
): ChainRow | null {
  let best: ChainRow | null = null;
  let bestWidth = Infinity;
  let bestHasOffsets = false;
  const position = row.call_start ?? row.name_start;

  for (const decl of byFile.get(fileKey(row)) ?? []) {
    const { span_start: start, span_end: end, lineStart, lineEnd } = decl;

    const hasOffsets =
      isFiniteNumber(position) && isFiniteNumber(start) && isFiniteNumber(end);

    let width: number;

    if (hasOffsets) {
      if (position < start || position >= end) continue;

      width = end - start;
    }

    else {
      if (
        !isFiniteNumber(lineStart) ||
        !isFiniteNumber(lineEnd) ||
        !(row.line >= lineStart && row.line <= lineEnd)
      )
        continue;

      width = lineEnd - lineStart;
    }

    if (
      best === null ||
      (hasOffsets && !bestHasOffsets) ||
      (hasOffsets === bestHasOffsets &&
        (width < bestWidth ||
          (width === bestWidth && decl.symbol < best.symbol)))
    ) {
      best = decl;
      bestWidth = width;
      bestHasOffsets = hasOffsets;
    }
  }

  return best;
}
