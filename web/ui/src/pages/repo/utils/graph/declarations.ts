import type { ChainRow } from "@/api/chain/types";
import type { DeclIndex, Span } from "./types";
import { inPrefix } from "../prefix";

export function declIndex(rows: readonly ChainRow[]): DeclIndex {
  const spans = new Map<string, Span[]>();
  const names = new Map<string, string>();
  const files = new Map<string, string>();

  for (const row of rows) {
    if (row.role !== "decl") {
      continue;
    }

    if (!names.has(row.symbol)) {
      names.set(row.symbol, row.name);
    }

    if (!files.has(row.symbol)) {
      files.set(row.symbol, row.file);
    }

    if (row.lineStart === null || row.lineEnd === null) {
      continue;
    }

    if (!Number.isFinite(row.lineStart) || !Number.isFinite(row.lineEnd)) {
      continue;
    }

    const key = `${row.repo}\0${row.file}`;
    const list = spans.get(key) ?? [];

    list.push({
      symbol: row.symbol,
      lineStart: row.lineStart,
      lineEnd: row.lineEnd,
    });

    spans.set(key, list);
  }

  return { spans, names, files };
}

export function narrowest(decls: readonly Span[], line: number): string | null {
  let best: Span | null = null;

  for (const decl of decls) {
    if (line < decl.lineStart || line > decl.lineEnd) {
      continue;
    }

    if (best === null) {
      best = decl;

      continue;
    }

    const span = decl.lineEnd - decl.lineStart;
    const bestSpan = best.lineEnd - best.lineStart;

    if (span < bestSpan || (span === bestSpan && decl.symbol < best.symbol)) {
      best = decl;
    }
  }

  return best === null ? null : best.symbol;
}

export function originHere(
  row: ChainRow,
  repo: string,
  prefix: string,
): boolean {
  if (row.originFile === null || row.originSymbol === null) {
    return false;
  }

  if (row.originSymbol === "") {
    return false;
  }

  if (row.originRepo !== null && row.originRepo !== repo) {
    return false;
  }

  return inPrefix(row.originFile, prefix);
}
