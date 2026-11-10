import { stronglyConnectedComponents } from "./strongly-connected-components";
import type { RepoCycleEdge } from "./types";

/** Циклы на уровне репозиториев: узел — снимок, ребро — свёрнутый `out.to`. SCC. */
export function repoCycleEdges(
  roots: { name: string; out?: { to: string }[] }[],
): RepoCycleEdge[] {
  const nodes = roots.map((r) => r.name);

  const nodeSet = new Set(nodes);
  const adjacency = new Map<string, string[]>();
  const reverseAdjacency = new Map<string, string[]>();

  for (const name of nodes) {
    adjacency.set(name, []);
    reverseAdjacency.set(name, []);
  }

  const edges: RepoCycleEdge[] = [];
  const seenPair = new Set<string>();

  for (const root of roots) {
    for (const e of root.out ?? []) {
      if (!nodeSet.has(e.to)) continue;

      const key = JSON.stringify([root.name, e.to]);

      if (seenPair.has(key)) continue;

      seenPair.add(key);
      edges.push({ from: root.name, to: e.to });
      adjacency.get(root.name)!.push(e.to);
      reverseAdjacency.get(e.to)!.push(root.name);
    }
  }

  const components = stronglyConnectedComponents(
    nodes,
    adjacency,
    reverseAdjacency,
  );

  const out: RepoCycleEdge[] = [];

  for (const e of edges) {
    const fromComponent = components.get(e.from);
    const toComponent = components.get(e.to);

    if (fromComponent == null || fromComponent !== toComponent) continue;

    out.push(e);
  }

  out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  return out;
}
