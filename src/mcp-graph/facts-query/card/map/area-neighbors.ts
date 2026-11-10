/** Соседние пути сохраняют снимок ребра и проверяют локальные границы только в своём снимке. */
import type { Node } from "../../../../code-index/file-graph";
import type { GraphData } from "../../../types.ts";
import { parentDir, underPrefix } from "../shared/repo.ts";
import type { AreaCount } from "./model.ts";

/** Первый каталог чужого пути после родителя области. Файл в этом родителе остаётся файлом. */
function neighborKey(area: string, foreign: string): string {
  const parent = parentDir(area);

  if (parent) {
    const parentSlash = `${parent}/`;

    if (foreign.startsWith(parentSlash)) {
      const rest = foreign.slice(parentSlash.length);
      const slash = rest.indexOf("/");

      if (slash === -1) return foreign;

      return `${parent}/${rest.slice(0, slash)}`;
    }
  }

  else if (!foreign.includes("/")) {
    return foreign;
  }

  const slash = foreign.indexOf("/");

  if (slash === -1) return foreign;

  return foreign.slice(0, slash);
}

function appendNeighbor(
  counts: Map<string, AreaCount>,
  graph: GraphData,
  area: string,
  file: string,
  direction: "←" | "→",
  edgeRepo?: string,
): void {
  const repo = edgeRepo ?? graph.repo;
  const sameRepo = repo === graph.repo;

  if (sameRepo && underPrefix(area, file)) return;

  const neighbor = neighborKey(area, file);

  if (!neighbor || (sameRepo && underPrefix(area, neighbor))) return;

  const label = `${direction} ${neighbor}`;
  const key = `${repo ?? ""}\0${label}`;
  const previous = counts.get(key);

  if (previous) previous.count += 1;

  else counts.set(key, { repo, label, count: 1 });
}

export function collectAreaNeighbors(
  graph: GraphData,
  area: string,
  node: Node,
  counts: Map<string, AreaCount>,
): void {
  for (const edge of node.in) {
    appendNeighbor(
      counts,
      graph,
      area,
      edge.from,
      "←",
      edge.repo,
    );
  }

  for (const edge of node.out) {
    appendNeighbor(
      counts,
      graph,
      area,
      edge.to,
      "→",
      edge.repo,
    );
  }
}
