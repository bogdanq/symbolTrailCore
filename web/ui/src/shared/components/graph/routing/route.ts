import { ROW_SLACK, type RowEnd, type LinePart, type Span } from "./types";
import { rowsOf } from "./rows";
import { busesOf, shouldLift } from "./buses";
import { laneOf } from "./lanes";

const JOINT = 0.04;

function nudge(part: LinePart, atStart: boolean, extra: number): LinePart {
  const dx = part.x2 - part.x1;
  const dy = part.y2 - part.y1;
  const len = Math.hypot(dx, dy);

  if (len < 1e-6 || extra === 0) {
    return part;
  }

  const ux = (dx / len) * extra;
  const uy = (dy / len) * extra;

  if (atStart) {
    return {
      x1: part.x1 - ux,
      y1: part.y1 - uy,
      x2: part.x2,
      y2: part.y2,
      arrow: part.arrow,
    };
  }

  return {
    x1: part.x1,
    y1: part.y1,
    x2: part.x2 + ux,
    y2: part.y2 + uy,
    arrow: part.arrow,
  };
}

export function routeRow(
  edge: RowEnd,
  lane: number,
  drop: number,
  gap: number,
): LinePart[] {
  const x1 = edge.fromX;
  const x2 = edge.toX;
  const fromBottom = edge.fromY - edge.fromHalf;
  const toBottom = edge.toY - edge.toHalf;
  const laneY = Math.min(fromBottom, toBottom) - drop - lane * gap;

  const rise = nudge(
    { x1, y1: fromBottom, x2: x1, y2: laneY, arrow: false },
    false,
    JOINT,
  );

  const run = nudge(
    nudge(
      { x1, y1: laneY, x2, y2: laneY, arrow: false },
      true,
      JOINT,
    ),
    false,
    JOINT,
  );

  const dropPart = nudge(
    { x1: x2, y1: laneY, x2, y2: toBottom, arrow: true },
    true,
    JOINT,
  );

  return [rise, run, dropPart];
}

export function routeRows(
  edges: readonly RowEnd[],
  centers: readonly { x: number; y: number }[],
  drop: number,
  gap: number,
): (LinePart[] | null)[] {
  return rowLanes(edges, centers).map((lane, index) =>
    lane === null
      ? null
      : routeRow(
          edges[index],
          lane,
          drop,
          gap,
        ),
  );
}

function rowSpans(edges: readonly RowEnd[]): Span[] {
  const spans: Span[] = [];

  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];

    if (edge === undefined) {
      continue;
    }

    if (Math.abs(edge.fromY - edge.toY) > ROW_SLACK) {
      continue;
    }

    const span = Math.abs(edge.toX - edge.fromX);

    if (span < 1e-4) {
      continue;
    }

    spans.push({
      index,
      left: Math.min(edge.fromX, edge.toX),
      right: Math.max(edge.fromX, edge.toX),
      y: (edge.fromY + edge.toY) / 2,
      toX: edge.toX,
      toY: edge.toY,
    });
  }

  return spans;
}

export function rowLanes(
  edges: readonly RowEnd[],
  centers: readonly { x: number; y: number }[],
): (number | null)[] {
  const routed: (number | null)[] = [];

  for (let index = 0; index < edges.length; index += 1) {
    routed.push(null);
  }

  const spans = rowSpans(edges);

  const buses = busesOf(spans);

  if (buses.length === 0) return routed;

  const busRows = rowsOf(buses);
  const centerRows = rowsOf(centers);

  for (const row of centerRows.values()) row.sort((a, b) => a.x - b.x);

  const lifted = buses.filter((bus) =>
    shouldLift(
      bus,
      busRows,
      edges,
      centerRows,
    ),
  );

  if (lifted.length === 0) {
    return routed;
  }

  const lanes = laneOf(lifted);

  for (let busIndex = 0; busIndex < lifted.length; busIndex += 1) {
    const bus = lifted[busIndex];
    const lane = lanes[busIndex] ?? 0;

    if (bus === undefined) {
      continue;
    }

    for (const index of bus.indexes) {
      const edge = edges[index];

      if (edge === undefined) {
        continue;
      }

      routed[index] = lane;
    }
  }

  return routed;
}
