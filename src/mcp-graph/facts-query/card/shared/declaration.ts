import type { Fact } from "../../../../code-index/fact-graph/index";
import { asIndex, graphsForRepo } from "../../../load";
import { declFactBySymbol, factsOf } from "../../../store";
import type { DeclRow, GraphData, QuerySource } from "../../../types";

type DeclarationTarget = {
  file: string;
  symbol: string;
  repo?: string;
};

/** Точный origin → объявление; тёзки и неоднозначный repo не подставляются. */
export function declarationReader(src: QuerySource) {
  const index = asIndex(src);
  const cache = new Map<GraphData, Map<string, Map<string, Fact[]>>>();

  return (target: DeclarationTarget): DeclRow | undefined => {
    const graphs = graphsForRepo(index, target.repo).filter(
      (graph) => graph.fileMap[target.file],
    );

    if (graphs.length !== 1) return undefined;

    const graph = graphs[0];
    let fact: Fact | undefined;

    if (graph.sql) {
      fact = declFactBySymbol(
        graph,
        target.file,
        target.symbol,
      );
    }

    else {
      let files = cache.get(graph);

      if (!files) {
        files = new Map();
        cache.set(graph, files);
      }

      let declarations = files.get(target.file);

      if (!declarations) {
        declarations = new Map();

        for (const item of factsOf(graph, target.file)) {
          if (item.role !== "decl") continue;

          const rows = declarations.get(item.symbol) ?? [];

          rows.push(item);
          declarations.set(item.symbol, rows);
        }

        files.set(target.file, declarations);
      }

      const matches = declarations.get(target.symbol) ?? [];

      if (matches.length === 1) fact = matches[0];
    }

    if (!fact) return undefined;

    return {
      file: target.file,
      fact,
      ...(graph.repo ? { repo: graph.repo } : {}),
    };
  };
}
