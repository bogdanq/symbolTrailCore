/** Точные SQL-адреса и резервный индекс файла принадлежат одному чтению цепочек. */
import type { Fact } from "../../../../../code-index/fact-graph";
import { declFactBySymbol } from "../../../../store";
import type { GraphData } from "../../../../types";
import { factsOf } from "../../../shared";
import {
  indexFileDeclarations,
  type FileDeclarationReader,
} from "./file-index";

export type ChainDeclarationReader = {
  exact: (file: string, symbol: string) => Fact | undefined;
  find: (file: string, symbol: string, child?: Fact) => Fact | undefined;
};

export function chainDeclarations(graph: GraphData): ChainDeclarationReader {
  const files = new Map<string, FileDeclarationReader>();
  const exactCache = new Map<string, Fact | undefined>();

  function exact(file: string, symbol: string): Fact | undefined {
    const key = JSON.stringify([file, symbol]);

    if (exactCache.has(key)) return exactCache.get(key);

    const fact = declFactBySymbol(
      graph,
      file,
      symbol,
    );

    exactCache.set(key, fact);

    return fact;
  }

  function find(file: string, symbol: string, child?: Fact): Fact | undefined {
    let readFile = files.get(file);

    if (graph.sql && !readFile) {
      const fact = exact(file, symbol);

      if (fact) return fact;
    }

    if (!readFile) {
      readFile = indexFileDeclarations(factsOf(graph, file));
      files.set(file, readFile);
    }

    return readFile(symbol, child);
  }

  return { exact, find };
}
