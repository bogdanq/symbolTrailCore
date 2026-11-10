/** Узкое чтение объявлений для точного разрешения экспортных позиций. */
import type { Fact } from "../../code-index/fact-graph";
import { sqlFileDeclarations } from "../../sqlite/store";
import type { GraphData } from "../types";
import { fileReads } from "./read-context";

export function exportDeclarationsOf(graph: GraphData, file: string): Fact[] {
  const cache = fileReads(graph, "declFiles");
  const existing = cache?.get(file);

  if (existing) return existing;

  const facts = fileReads(graph, "files")?.get(file);

  const declarations = facts
    ? facts.filter((fact) => fact.role === "decl")
    : graph.sql
      ? sqlFileDeclarations(graph.sql.db, [{ repo: graph.sql.repo, file }]).map(
          (row) => row.fact,
        )
      : (graph.factsMap[file]?.facts ?? []).filter(
          (fact) => fact.role === "decl",
        );

  cache?.set(file, declarations);

  return declarations;
}
