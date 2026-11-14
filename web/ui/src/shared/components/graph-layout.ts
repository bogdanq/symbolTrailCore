import { clipDirectedEdge } from "./graph/routing/geometry";

export type {
  Rgb,
  LayoutPoint,
  LayoutFrame,
  LaidOut,
} from "./graph/layout/types";

export type { DirectedEnds } from "./graph/routing/geometry";
export type { RowEnd, LinePart } from "./graph/routing/types";
export { FRAME_GAP } from "./graph/layout/packing";
export { layoutGraph } from "./graph/layout/graph";
export { heatRgb, maxCommits, layoutHeat } from "./graph/layout/heat";
export { parallelShift, shiftLine } from "./graph/routing/geometry";
export { routeRow, routeRows, rowLanes } from "./graph/routing/route";

export function directedEnds(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fromHalf: number,
  toHalf: number,
  shift: number,
  arrow: number,
) {
  return clipDirectedEdge(
    { fromX, fromY, toX, toY, fromHalf, toHalf },
    shift,
    arrow,
  );
}
