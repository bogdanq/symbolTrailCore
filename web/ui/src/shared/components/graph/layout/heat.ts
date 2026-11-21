import type { CanvasNode, HeatPoint } from "../types";
import type { LaidOut, Rgb } from "./types";
import { layoutHierarchy } from "./graph";

const HEAT_MIN_SPAN = 0.45;
const HEAT_SPAN_SCALE = 3;

const COOL: Rgb = [147 / 255, 197 / 255, 253 / 255];
const AMBER: Rgb = [217 / 255, 119 / 255, 6 / 255];
const WARM: Rgb = [185 / 255, 28 / 255, 28 / 255];

function maxOf(values: readonly number[]): number {
  let max = 0;

  for (const value of values) {
    if (value > max) {
      max = value;
    }
  }

  return max;
}

function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
}

export function heatRgb(point: HeatPoint, maxShas: number): Rgb {
  if (point.shas === 0 || point.lines === null) {
    return COOL;
  }

  const scale = maxShas <= 0 ? 0 : Math.min(point.shas / maxShas, 1);

  if (scale < 0.5) {
    return mix(
      COOL,
      AMBER,
      scale * 2,
    );
  }

  return mix(
    AMBER,
    WARM,
    (scale - 0.5) * 2,
  );
}

export function maxCommits(points: readonly HeatPoint[]): number {
  let max = 0;

  for (const point of points) {
    if (point.lines === null || point.shas === 0) {
      continue;
    }

    max = Math.max(max, point.shas);
  }

  return max;
}

function heatMeasure(point: HeatPoint): number {
  if (point.lines !== null && point.lines > 0) {
    return point.lines;
  }

  if (point.size !== null && point.size > 0) {
    return point.size;
  }

  return 1;
}

export function layoutHeat(points: readonly HeatPoint[]): LaidOut {
  const unique = new Map<string, HeatPoint>();

  for (const point of points) {
    if (!unique.has(point.id)) unique.set(point.id, point);
  }

  const measures = [...unique.values()].map(heatMeasure);
  const maxMeasure = Math.max(1, maxOf(measures));
  const spans = new Map<string, number>();
  const nodes: CanvasNode[] = [];

  for (const point of unique.values()) {
    spans.set(
      point.id,
      Math.max(
        HEAT_MIN_SPAN,
        Math.sqrt(heatMeasure(point) / maxMeasure) * HEAT_SPAN_SCALE,
      ),
    );

    nodes.push({ id: point.id, label: point.label, type: "file" });
  }

  return layoutHierarchy(nodes, spans);
}
