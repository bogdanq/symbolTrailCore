import type { FileMap } from "../types";
import { stronglyConnectedComponents } from "./strongly-connected-components";
import type { FederatedCycleEdge } from "./types";

/** Циклы по всем снимкам: узлы `repo + file`, кросс-репо `out.repo` — ребро между снимками. */
export function federatedCycleEdges(
  entries: { repo?: string; fileMap: FileMap }[],
  startKeys?: Set<string>,
): FederatedCycleEdge[] {
  const keyOf = (repo: string | undefined, file: string): string =>
    `${repo ?? ""}\0${file}`;

  const nodes = new Set<string>();

  for (const entry of entries) {
    for (const id of Object.keys(entry.fileMap))
      nodes.add(keyOf(entry.repo, id));
  }

  const outList = new Map<string, FederatedCycleEdge[]>();

  for (const key of nodes) outList.set(key, []);

  for (const entry of entries) {
    for (const node of Object.values(entry.fileMap)) {
      const fromKey = keyOf(entry.repo, node.id);

      for (const e of node.out) {
        if (e.kind !== "import" && e.kind !== "reexport") continue;

        const toRepo = e.repo ?? entry.repo;
        const toKey = keyOf(toRepo, e.to);

        if (!nodes.has(toKey)) continue;

        const edge: FederatedCycleEdge = {
          from: node.id,
          to: e.to,
          kind: e.kind,
        };

        if (e.line != null) edge.line = e.line;

        if (entry.repo) edge.fromRepo = entry.repo;

        if (toRepo) edge.toRepo = toRepo;

        outList.get(fromKey)!.push(edge);
      }
    }
  }

  const adjacency = new Map<string, string[]>();
  const reverseAdjacency = new Map<string, string[]>();

  for (const key of nodes) {
    adjacency.set(key, []);
    reverseAdjacency.set(key, []);
  }

  for (const [fromKey, edges] of outList) {
    for (const e of edges) {
      const toKey = keyOf(e.toRepo, e.to);
      adjacency.get(fromKey)!.push(toKey);
      reverseAdjacency.get(toKey)!.push(fromKey);
    }
  }

  const components = stronglyConnectedComponents(
    nodes,
    adjacency,
    reverseAdjacency,
  );

  let selectedComponents: Set<number> | undefined;

  if (startKeys && startKeys.size > 0) {
    selectedComponents = new Set<number>();

    for (const key of startKeys) {
      const component = components.get(key);

      if (component != null) selectedComponents.add(component);
    }

    if (selectedComponents.size === 0) return [];
  }

  const seenEdge = new Set<string>();
  const out: FederatedCycleEdge[] = [];

  for (const [fromKey, edges] of outList) {
    for (const e of edges) {
      const toKey = keyOf(e.toRepo, e.to);
      const fromComponent = components.get(fromKey);
      const toComponent = components.get(toKey);

      if (fromComponent == null || fromComponent !== toComponent) continue;

      if (selectedComponents && !selectedComponents.has(fromComponent))
        continue;

      const key = JSON.stringify([
        e.fromRepo ?? "",
        e.from,
        e.toRepo ?? "",
        e.to,
        e.kind,
      ]);

      if (seenEdge.has(key)) continue;

      seenEdge.add(key);
      out.push(e);
    }
  }

  out.sort(
    (a, b) =>
      (a.fromRepo ?? "").localeCompare(b.fromRepo ?? "") ||
      a.from.localeCompare(b.from) ||
      (a.toRepo ?? "").localeCompare(b.toRepo ?? "") ||
      a.to.localeCompare(b.to),
  );

  return out;
}
