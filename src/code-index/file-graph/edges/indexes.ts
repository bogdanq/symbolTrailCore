import type { InEdge, Node, OutEdge } from "../types.ts";
import { edgeKey } from "./identity.ts";
import {
  ALL_SPECIFIERS,
  type EdgeDetails,
  type SpecifierEdge,
} from "./model.ts";

function nodeIndex<T extends EdgeDetails>(
  node: Node,
  cache: Map<Node, Map<string, T>>,
  edges: T[],
  fileOf: (edge: T) => string,
): Map<string, T> {
  const cached = cache.get(node);

  if (cached) return cached;

  const index = new Map<string, T>();

  for (const edge of edges) {
    const key = edgeKey({ ...edge, file: fileOf(edge) });

    if (!index.has(key)) index.set(key, edge);
  }

  cache.set(node, index);

  return index;
}

/** Индексы только для одного построения рёбер; массивы Node остаются форматом графа. */
export class EdgeIndexes {
  private readonly outgoing = new Map<Node, Map<string, OutEdge>>();
  private readonly incoming = new Map<Node, Map<string, InEdge>>();
  private readonly names = new Map<SpecifierEdge, Set<string>>();

  specifierNames(edge: SpecifierEdge): Set<string> {
    let names = this.names.get(edge);

    if (!names) {
      names = new Set(
        edge.specifiers.filter((name) => name !== ALL_SPECIFIERS),
      );

      edge.specifiers = names.size ? [...names] : [ALL_SPECIFIERS];
      this.names.set(edge, names);
    }

    return names;
  }

  mergeSpecifiers(edge: SpecifierEdge, incoming: string[]): void {
    const names = this.specifierNames(edge);

    for (const name of incoming) {
      if (name === ALL_SPECIFIERS || names.has(name)) continue;

      if (names.size === 0) edge.specifiers = [];

      names.add(name);
      edge.specifiers.push(name);
    }
  }

  out(node: Node): Map<string, OutEdge> {
    return nodeIndex(
      node,
      this.outgoing,
      node.out,
      (edge) => edge.to,
    );
  }

  in(node: Node): Map<string, InEdge> {
    return nodeIndex(
      node,
      this.incoming,
      node.in,
      (edge) => edge.from,
    );
  }
}
