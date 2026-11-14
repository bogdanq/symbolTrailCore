import { ROW_SLACK, type Bus } from "./types";
import { meets, nearRows, sameRow } from "./rows";

function laneBusy(rows: ReadonlyMap<number, Bus[]>, bus: Bus): boolean {
  for (const bucket of nearRows(rows, bus.y)) {
    if (
      bucket.some(
        (other) =>
          sameRow(other.y, bus.y) &&
          meets(
            bus.left,
            bus.right,
            other.left,
            other.right,
          ),
      )
    )
      return true;
  }

  return false;
}

function byWidth(left: Bus, right: Bus): number {
  const width = left.right - left.left - (right.right - right.left);

  if (width !== 0) {
    return width;
  }

  return left.left - right.left;
}

export function laneOf(buses: readonly Bus[]): number[] {
  const order = buses.map((bus, index) => ({ bus, index }));

  order.sort((left, right) => byWidth(left.bus, right.bus));
  const lanes: Map<number, Bus[]>[] = [];

  const assigned = buses.map(() => 0);

  for (const item of order) {
    let lane = 0;

    while (lane < lanes.length) {
      if (!laneBusy(lanes[lane], item.bus)) break;

      lane += 1;
    }

    const rows = lanes[lane] ?? new Map<number, Bus[]>();
    const key = Math.floor(item.bus.y / ROW_SLACK);
    const bucket = rows.get(key) ?? [];
    bucket.push(item.bus);
    rows.set(key, bucket);
    lanes[lane] = rows;
    assigned[item.index] = lane;
  }

  return assigned;
}
