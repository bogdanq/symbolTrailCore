import { CROSS_PAD, ROW_SLACK } from "./types";

export function rowsOf<T extends { y: number }>(
  items: readonly T[],
): Map<number, T[]> {
  const rows = new Map<number, T[]>();

  for (const item of items) {
    const key = Math.floor(item.y / ROW_SLACK);
    const row = rows.get(key) ?? [];
    row.push(item);
    rows.set(key, row);
  }

  return rows;
}

export function* nearRows<T>(
  rows: ReadonlyMap<number, T[]>,
  y: number,
): Generator<T[]> {
  const key = Math.floor(y / ROW_SLACK);

  for (let offset = -1; offset <= 1; offset += 1) {
    const row = rows.get(key + offset);

    if (row !== undefined) yield row;
  }
}

export function covers(
  left: number,
  right: number,
  otherLeft: number,
  otherRight: number,
): boolean {
  return left < otherRight - CROSS_PAD && right > otherLeft + CROSS_PAD;
}

export function meets(
  left: number,
  right: number,
  otherLeft: number,
  otherRight: number,
): boolean {
  return left < otherRight + CROSS_PAD && right > otherLeft - CROSS_PAD;
}

export function sameRow(left: number, right: number): boolean {
  return Math.abs(left - right) <= ROW_SLACK;
}
