import type { CanvasEdge } from "../types";
import type { LayoutPoint } from "../layout/types";
import { parallelShift } from "../routing/geometry";
import { rowLanes } from "../routing/route";
import type { LocatedEdge } from "./edge-types";

const DASHES_PER_PART = 12;

function pairKey(edge: CanvasEdge): string {
  return edge.from <= edge.to
    ? `${edge.from}\0${edge.to}`
    : `${edge.to}\0${edge.from}`;
}

function endpoints(
  points: readonly LayoutPoint[],
  edges: readonly CanvasEdge[],
) {
  const at = new Map(points.map((point) => [point.id, point]));
  const usable: { edge: CanvasEdge; from: LayoutPoint; to: LayoutPoint }[] = [];

  for (const edge of edges) {
    const from = at.get(edge.from);
    const to = at.get(edge.to);

    if (from !== undefined && to !== undefined) usable.push({ edge, from, to });
  }

  return usable;
}

export function locateEdges(
  points: readonly LayoutPoint[],
  edges: readonly CanvasEdge[],
) {
  const usable = endpoints(points, edges);
  const totals = new Map<string, number>();

  for (const { edge } of usable) {
    const key = pairKey(edge);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }

  const ends = usable.map(({ from, to }) => ({
    fromX: from.x,
    fromY: from.y,
    toX: to.x,
    toY: to.y,
    fromHalf: from.span / 2,
    toHalf: to.span / 2,
  }));

  const lanes = rowLanes(ends, points);
  const seen = new Map<string, number>();
  const byNode = new Map<string, number[]>();
  let shafts = 0;

  const located = usable.map(({ edge, from, to }, index): LocatedEdge => {
    const key = pairKey(edge);
    const slot = seen.get(key) ?? 0;
    const lane = lanes[index];

    if (lane === null) seen.set(key, slot + 1);

    const shift = parallelShift(slot, totals.get(key) ?? 1);

    const result = {
      edge,
      from,
      to,
      lane,
      shift: edge.from <= edge.to ? shift : -shift,
      spread: Math.abs(parallelShift(0, totals.get(key) ?? 1)),
      shaft: shafts,
      shaftsPerPart: edge.kind === "parent" ? DASHES_PER_PART : 1,
      head: index,
    };

    shafts += (lane === null ? 1 : 3) * result.shaftsPerPart;

    for (const id of new Set([edge.from, edge.to])) {
      const related = byNode.get(id) ?? [];
      related.push(index);
      byNode.set(id, related);
    }

    return result;
  });

  return { located, byNode, shafts };
}
