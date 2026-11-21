import type { CanvasNode } from "../types";
import type { LaidOut, LayoutPoint } from "./types";
import { buildHierarchy, type GroupBlock } from "./hierarchy";
import { packGroup } from "./packing";

function shiftOf(points: readonly LayoutPoint[]): { x: number; y: number } {
  const first = points[0];

  if (first === undefined) {
    return { x: 0, y: 0 };
  }

  let minX = first.x;
  let maxX = first.x;
  let minY = first.y;
  let maxY = first.y;

  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function walk(block: GroupBlock, x: number, y: number, result: LaidOut): void {
  if (block.group.kind !== null) {
    result.frames.push({
      kind: block.group.kind,
      label: block.group.label,
      x: x + block.w / 2,
      y: -(y + block.h / 2),
      w: block.w,
      h: block.h,
    });
  }

  for (const item of block.items) {
    if ("group" in item.content) {
      walk(
        item.content,
        x + item.x,
        y + item.y,
        result,
      );
    }

    else {
      result.points.push({
        ...item.content,
        x: x + item.x + item.w / 2,
        y: -(y + item.y + item.h / 2),
      });
    }
  }
}

export function layoutHierarchy(
  nodes: readonly CanvasNode[],
  spans?: ReadonlyMap<string, number>,
): LaidOut {
  const root = buildHierarchy(nodes, spans);
  const result: LaidOut = { points: [], frames: [] };

  walk(
    packGroup(root, spans !== undefined),
    0,
    0,
    result,
  );

  const shift = shiftOf(result.points);

  return {
    points: result.points.map((point) => ({
      ...point,
      x: point.x - shift.x,
      y: point.y - shift.y,
    })),
    frames: result.frames.map((frame) => ({
      ...frame,
      x: frame.x - shift.x,
      y: frame.y - shift.y,
    })),
  };
}

export function layoutGraph(nodes: readonly CanvasNode[]): LaidOut {
  return layoutHierarchy(nodes);
}
