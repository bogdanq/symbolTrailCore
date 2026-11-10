/** Каждая глубина родителей загружается пакетом без повторения адресов. */
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../../store";
import type { GraphData, SearchHit } from "../../../../types";
import type { ChainDeclarationReader } from "./lookup";

export function prefetchChains(
  hits: readonly SearchHit[],
  graphOf: (hit: SearchHit) => GraphData,
  declarationsOf: (graph: GraphData) => ChainDeclarationReader,
): void {
  const seen = new Map<GraphData, Set<string>>();
  let pending = new Map<GraphData, DeclarationAddress[]>();

  function enqueue(graph: GraphData, file: string, symbol: string): void {
    let visited = seen.get(graph);

    if (!visited) {
      visited = new Set();
      seen.set(graph, visited);
    }

    const key = JSON.stringify([file, symbol]);

    if (visited.has(key)) return;

    visited.add(key);
    const addresses = pending.get(graph) ?? [];
    addresses.push({ file, symbol });
    pending.set(graph, addresses);
  }

  for (const hit of hits) {
    if (!hit.symbol) continue;

    const graph = graphOf(hit);

    if (graph.sql)
      enqueue(
        graph,
        hit.file,
        hit.symbol,
      );
  }

  while (pending.size > 0) {
    const current = pending;
    pending = new Map();

    for (const [graph, targets] of current) {
      prefetchDeclarations(graph, targets);
      const declarations = declarationsOf(graph);

      for (const target of targets) {
        const fact = declarations.exact(target.file, target.symbol);

        if (fact?.parent)
          enqueue(
            graph,
            target.file,
            fact.parent,
          );
      }
    }
  }
}
