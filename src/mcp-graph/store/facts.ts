/** Чтение фактов и объявлений одного снимка. */
import type { Fact } from "../../code-index/fact-graph";
import type { DeclRow, GraphData } from "../types";
import {
  readFactFiles,
  sqlDeclBySymbol,
  sqlFactsByName,
  sqlFactsOfFile,
  sqlNameBySymbol,
  sqlAreaFacts,
} from "../../sqlite/store";
import { mapFacts } from "./context";
import {
  cachedNamedDeclarations,
  rememberNamedDeclarations,
} from "./named-declaration-cache";
import { declarationReads, fileReads, symbolNameReads } from "./read-context";

export function usesSql(graph: GraphData): boolean {
  return graph.sql != null;
}

export function factsOf(graph: GraphData, fileId: string): Fact[] {
  const cache = fileReads(graph, "files");
  const existing = cache?.get(fileId);

  if (existing) return existing;

  const facts = graph.sql
    ? sqlFactsOfFile(graph.sql, fileId)
    : (graph.factsMap[fileId]?.facts ?? []);

  cache?.set(fileId, facts);

  return facts;
}

export function allFacts(graph: GraphData): DeclRow[] {
  if (graph.sql) {
    // полный скан repo, когда имя не задано; иначе factsByName
    const files = readFactFiles(graph.sql.db, graph.sql.repo);
    const out: DeclRow[] = [];

    for (const file of files) {
      for (const fact of sqlFactsOfFile(graph.sql, file)) {
        const row: DeclRow = { file, fact };

        if (graph.repo) row.repo = graph.repo;

        out.push(row);
      }
    }

    return out;
  }

  return [...mapFacts(graph)];
}

export function areaFacts(graph: GraphData, prefix: string): DeclRow[] {
  if (graph.sql) {
    const rows = sqlAreaFacts(graph.sql, prefix);

    if (graph.repo) {
      for (const row of rows) row.repo = graph.repo;
    }

    return rows;
  }

  return allFacts(graph).filter(
    ({ file, fact }) =>
      (fact.role === "decl" &&
        (file === prefix || file.startsWith(`${prefix}/`))) ||
      (fact.role === "call" &&
        fact.origin?.file &&
        (fact.origin.file === prefix ||
          fact.origin.file.startsWith(`${prefix}/`))),
  );
}

export function factsByName(
  graph: GraphData,
  name: string,
  fileId?: string,
): DeclRow[] {
  if (graph.sql) {
    const rows = sqlFactsByName(
      graph.sql,
      name,
      fileId,
    );

    rememberNamedDeclarations(
      graph,
      name,
      rows,
      fileId,
    );

    if (graph.repo) {
      for (const row of rows) row.repo = graph.repo;
    }

    else {
      for (const row of rows) delete row.repo;
    }

    return rows;
  }

  const out: DeclRow[] = [];

  for (const row of mapFacts(graph, fileId)) {
    if (row.fact.name !== name) continue;

    out.push(row);
  }

  return out;
}

export function declsNamed(
  graph: GraphData,
  name: string,
  fileId?: string,
  line?: number,
): DeclRow[] {
  const cached = cachedNamedDeclarations(
    graph,
    name,
    fileId,
    line,
  );

  if (cached) return cached;

  return factsByName(
    graph,
    name,
    fileId,
  ).filter((row) => row.fact.role === "decl");
}

export function nameForSymbol(
  graph: GraphData,
  file: string,
  symbol: string,
): string | undefined {
  const cache = symbolNameReads(graph);
  const key = JSON.stringify([file, symbol]);

  if (cache?.has(key)) return cache.get(key);

  const name = graph.sql
    ? sqlNameBySymbol(
        graph.sql,
        file,
        symbol,
      )
    : factsOf(graph, file).find((f) => f.symbol === symbol)?.name;

  cache?.set(key, name);

  return name;
}

export function declFactBySymbol(
  graph: GraphData,
  file: string,
  symbol: string,
): Fact | undefined {
  const key = JSON.stringify([file, symbol]);
  const cache = declarationReads(graph);

  if (cache?.has(key)) return cache.get(key);

  const fact = graph.sql
    ? sqlDeclBySymbol(
        graph.sql,
        file,
        symbol,
      )
    : factsOf(graph, file).find(
        (item) => item.role === "decl" && item.symbol === symbol,
      );

  cache?.set(key, fact);

  return fact;
}
