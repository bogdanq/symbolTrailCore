/** Чтение цепочек родителей с изоляцией репозиториев и защитой от циклов. */
import type { Fact } from "../../../../code-index/fact-graph";
import { asIndex } from "../../../load";
import type { GraphData, QuerySource, SearchHit } from "../../../types";
import { graphForRow } from "../../shared";
import {
  chainDeclarations,
  type ChainDeclarationReader,
} from "./declaration-chains/lookup";
import { prefetchChains } from "./declaration-chains/prefetch";

export function declarationChainReader(
  src: QuerySource,
  hits: readonly SearchHit[],
): (hit: SearchHit) => Fact[] {
  const index = asIndex(src);
  const graphs = new Map<string, GraphData>();
  const readers = new Map<GraphData, ChainDeclarationReader>();

  function graphOf(hit: SearchHit): GraphData {
    const key = JSON.stringify([hit.repo ?? "", hit.file]);
    let graph = graphs.get(key);

    if (!graph) {
      graph = graphForRow(index, hit);
      graphs.set(key, graph);
    }

    return graph;
  }

  function declarationsOf(graph: GraphData): ChainDeclarationReader {
    let reader = readers.get(graph);

    if (!reader) {
      reader = chainDeclarations(graph);
      readers.set(graph, reader);
    }

    return reader;
  }

  prefetchChains(
    hits,
    graphOf,
    declarationsOf,
  );

  return (hit) => {
    if (!hit.symbol) return [];

    const declarations = declarationsOf(graphOf(hit));
    const chain: Fact[] = [];
    const seen = new Set<string>();
    let symbol: string | undefined = hit.symbol;
    let child: Fact | undefined;

    while (symbol && !seen.has(symbol)) {
      seen.add(symbol);

      const fact = declarations.find(
        hit.file,
        symbol,
        child,
      );

      if (!fact) break;

      chain.push(fact);
      child = fact;
      symbol = fact.parent;
    }

    return chain;
  };
}
