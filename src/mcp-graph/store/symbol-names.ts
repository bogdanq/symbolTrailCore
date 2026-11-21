/** Имена символов загружаются пакетами и живут только в кадре запроса. */
import { sqlNamesBySymbols } from "../../sqlite/store";
import type { GraphData } from "../types";
import { symbolNameReads } from "./read-context";

export function prefetchSymbolNames(
  graph: GraphData,
  targets: readonly { file: string; symbol?: string | null }[],
): void {
  if (!graph.sql) return;

  const cache = symbolNameReads(graph);

  if (!cache) return;

  const pending = new Map<string, { file: string; symbol: string }>();

  for (const target of targets) {
    if (!target.symbol) continue;

    const key = JSON.stringify([target.file, target.symbol]);

    if (!cache.has(key)) {
      pending.set(key, { file: target.file, symbol: target.symbol });
    }
  }

  const rows = sqlNamesBySymbols(
    graph.sql.db,
    [...pending.values()].map((target) => ({
      ...target,
      repo: graph.sql!.repo,
    })),
  );

  for (const key of pending.keys()) cache.set(key, undefined);

  for (const row of rows) {
    cache.set(JSON.stringify([row.file, row.symbol]), row.name);
  }
}
