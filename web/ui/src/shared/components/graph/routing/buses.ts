import { CROSS_PAD, type Bus, type RowEnd, type Span } from "./types";
import { covers, nearRows, sameRow } from "./rows";

function foreignCenter(
  bus: Bus,
  edges: readonly RowEnd[],
  centerX: number,
): boolean {
  for (const index of bus.indexes) {
    const edge = edges[index];

    if (edge === undefined) {
      continue;
    }

    if (Math.abs(centerX - edge.fromX) <= CROSS_PAD) {
      return false;
    }

    if (Math.abs(centerX - edge.toX) <= CROSS_PAD) {
      return false;
    }
  }

  return true;
}

function crossesCenter(
  bus: Bus,
  edges: readonly RowEnd[],
  centers: ReadonlyMap<number, { x: number; y: number }[]>,
): boolean {
  for (const row of nearRows(centers, bus.y)) {
    let left = 0;
    let right = row.length;

    while (left < right) {
      const middle = Math.floor((left + right) / 2);

      if (row[middle].x <= bus.left + CROSS_PAD) left = middle + 1;

      else right = middle;
    }

    for (let index = left; index < row.length; index += 1) {
      const center = row[index];

      if (center.x >= bus.right - CROSS_PAD) break;

      if (
        sameRow(center.y, bus.y) &&
        foreignCenter(
          bus,
          edges,
          center.x,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

export function busesOf(spans: readonly Span[]): Bus[] {
  const groups = new Map<string, Bus>();

  for (const span of spans) {
    const key = `${span.toX.toFixed(3)}\0${span.toY.toFixed(3)}`;
    const bus = groups.get(key);

    if (bus === undefined) {
      groups.set(key, {
        indexes: [span.index],
        left: span.left,
        right: span.right,
        y: span.y,
      });

      continue;
    }

    bus.indexes.push(span.index);
    bus.left = Math.min(bus.left, span.left);
    bus.right = Math.max(bus.right, span.right);
  }

  return [...groups.values()];
}

function overlapsBus(bus: Bus, buses: ReadonlyMap<number, Bus[]>): boolean {
  for (const row of nearRows(buses, bus.y)) {
    for (const other of row) {
      if (other === bus || !sameRow(other.y, bus.y)) {
        continue;
      }

      if (
        covers(
          bus.left,
          bus.right,
          other.left,
          other.right,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

export function shouldLift(
  bus: Bus,
  buses: ReadonlyMap<number, Bus[]>,
  edges: readonly RowEnd[],
  centers: ReadonlyMap<number, { x: number; y: number }[]>,
): boolean {
  if (bus.indexes.length >= 2) {
    return true;
  }

  if (
    crossesCenter(
      bus,
      edges,
      centers,
    )
  ) {
    return true;
  }

  return overlapsBus(bus, buses);
}
