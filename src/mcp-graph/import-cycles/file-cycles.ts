import type { FileMap } from "../types";
import { stronglyConnectedComponents } from "./strongly-connected-components";
import type { CycleEdge } from "./types";

/** Рёбра import/reexport, которые лежат в цикле file-map (SCC). Не CFA. */
export function importCycleEdges(
  fileMap: FileMap,
  startId?: string,
  repo?: string,
): CycleEdge[] {
  const nodes = Object.keys(fileMap);
  const outList = new Map<string, CycleEdge[]>();

  for (const id of nodes) outList.set(id, []);

  for (const node of Object.values(fileMap)) {
    for (const e of node.out) {
      if (e.kind !== "import" && e.kind !== "reexport") continue;

      if (e.repo != null && e.repo !== repo) continue;

      if (!fileMap[e.to]) continue;

      const edge: CycleEdge = { from: node.id, to: e.to, kind: e.kind };

      if (e.line != null) edge.line = e.line;

      outList.get(node.id)!.push(edge);
    }
  }

  const adjacency = new Map<string, string[]>();
  const reverseAdjacency = new Map<string, string[]>();

  for (const id of nodes) {
    adjacency.set(id, []);
    reverseAdjacency.set(id, []);
  }

  for (const edges of outList.values()) {
    for (const e of edges) {
      adjacency.get(e.from)!.push(e.to);
      reverseAdjacency.get(e.to)!.push(e.from);
    }
  }

  const components = stronglyConnectedComponents(
    nodes,
    adjacency,
    reverseAdjacency,
  );

  const startComponent = startId ? components.get(startId) : undefined;

  if (startId && startComponent == null) return [];

  const seenEdge = new Set<string>();
  const out: CycleEdge[] = [];

  for (const edges of outList.values()) {
    for (const e of edges) {
      const fromComponent = components.get(e.from);
      const toComponent = components.get(e.to);

      // Любое ребро внутри одной SCC лежит в цикле, включая петлю.
      if (fromComponent == null || fromComponent !== toComponent) continue;

      if (startComponent != null && fromComponent !== startComponent) continue;

      const key = JSON.stringify([e.from, e.to, e.kind]);

      if (seenEdge.has(key)) continue;

      seenEdge.add(key);
      out.push(e);
    }
  }

  out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  return out;
}
