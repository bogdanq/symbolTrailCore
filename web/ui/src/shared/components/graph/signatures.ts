import type { CanvasEdge, HeatPoint, SceneData } from "./types";
import { byName } from "./order";

export function idSignature(data: SceneData): string {
  const ids =
    data.layout === "heat"
      ? data.heat.map((point) => point.id)
      : data.nodes.map((node) =>
          JSON.stringify([
            node.id,
            node.type,
            node.repo,
            node.file,
            node.folder,
          ]),
        );

  return `${data.layout}\0${[...new Set(ids)].sort(byName).join("\0")}`;
}

export function edgeSignature(edges: readonly CanvasEdge[]): string {
  return edges
    .map((edge) =>
      JSON.stringify([
        edge.from,
        edge.to,
        edge.cycle,
        edge.kind,
        edge.site?.name,
        edge.site?.line,
      ]),
    )
    .sort(byName)
    .join("\n");
}

function metricSignature(
  points: readonly HeatPoint[],
  commits: boolean,
): string {
  return points
    .map((point) => {
      const lines = point.lines === null ? "" : String(point.lines);
      const size = point.size === null ? "" : String(point.size);
      const metrics = `${lines}\0${size}`;

      return commits
        ? `${point.id}\0${point.shas}\0${metrics}`
        : `${point.id}\0${metrics}`;
    })
    .sort(byName)
    .join("\n");
}

export function heatSignature(points: readonly HeatPoint[]): string {
  return metricSignature(points, true);
}

export function spanSignature(points: readonly HeatPoint[]): string {
  return metricSignature(points, false);
}
