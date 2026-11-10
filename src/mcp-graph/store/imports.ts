/** Рёбра импортов, использующие указанное имя. */
import {
  sqlEdgesBySpecifierName,
  type SpecifierEdge,
} from "../../sqlite/store";
import type { QuerySource } from "../types";
import { asIndex } from "./context";

export function edgesBySpecifierName(
  src: QuerySource,
  name: string,
): SpecifierEdge[] {
  const index = asIndex(src);

  if (index.db) return sqlEdgesBySpecifierName(index.db, name);

  const out: SpecifierEdge[] = [];

  for (const graph of index.graphs) {
    for (const node of Object.values(graph.fileMap)) {
      for (const edge of node.in) {
        if (
          edge.kind !== "import" ||
          edge.sideEffect ||
          !edge.specifiers?.includes(name)
        )
          continue;

        const e: SpecifierEdge = {
          fromFile: edge.from,
          toFile: node.id,
          importerRepo: edge.repo ?? graph.repo ?? graph.sql?.repo ?? "",
          toRepo: edge.repo ? (graph.repo ?? null) : null,
        };

        if (edge.line != null) e.line = edge.line;

        const nl = edge.nameLine?.[name];

        if (nl != null) e.nameLine = nl;

        out.push(e);
      }
    }
  }

  return out;
}

export type { SpecifierEdge };
