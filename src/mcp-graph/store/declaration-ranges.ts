/** Диапазоны объявлений опубликованного снимка. */
import {
  sqlDeclLines,
  sqlDeclRangesOfFile,
  type DeclRange,
} from "../../sqlite/store";
import type { GraphData } from "../types";
import { declarationRangeReads } from "./read-context";

export function declRangesOfFile(
  graph: GraphData,
  file: string,
): ReadonlyMap<string, DeclRange> {
  const cache = declarationRangeReads(graph);
  const existing = cache?.get(file);

  if (existing) return existing;

  const ranges = new Map<string, DeclRange>();

  if (graph.sql) {
    for (const range of sqlDeclRangesOfFile(graph.sql, file)) {
      ranges.set(range.symbol, range);
    }
  }

  else {
    for (const [symbol, range] of Object.entries(
      graph.gitMap?.decl_lines ?? {},
    )) {
      if (range.file === file) ranges.set(symbol, range);
    }
  }

  cache?.set(file, ranges);

  return ranges;
}

export function declLines(
  graph: GraphData,
  symbol: string,
): { file: string; line_start: number; line_end: number } | undefined {
  if (graph.sql) return sqlDeclLines(graph.sql, symbol);

  const d = graph.gitMap?.decl_lines[symbol];

  if (!d) return undefined;

  return { file: d.file, line_start: d.line_start, line_end: d.line_end };
}
