import { clipDirectedEdge } from "../routing/geometry";
import { routeRow } from "../routing/route";
import type { LinePart } from "../routing/types";
import type { GraphEdgeStyle, LocatedEdge, Segment } from "./edge-types";

const HEAD_PX = 8;
const HEAD_MAX = 0.42;
const PARALLEL_RADIUS_SHARE = 0.8;

function trace(part: LinePart, arrow: number): Segment | null {
  const dx = part.x2 - part.x1;
  const dy = part.y2 - part.y1;
  const length = Math.hypot(dx, dy);

  if (length < 1e-4) return null;

  const head = part.arrow ? Math.min(Math.max(arrow, 0), length * 0.72) : 0;

  return {
    x1: part.x1,
    y1: part.y1,
    x2: part.x2 - (dx / length) * head,
    y2: part.y2 - (dy / length) * head,
    tipX: part.x2,
    tipY: part.y2,
    angle: Math.atan2(dy, dx),
    head,
  };
}

export function edgeSegments(
  located: LocatedEdge,
  style: GraphEdgeStyle,
  raised = false,
): (Segment | null)[] {
  const { from, to, edge } = located;
  const fromHalf = (from.span * style.scale(edge.from)) / 2;
  const toHalf = (to.span * style.scale(edge.to)) / 2;

  const screenHead = style.unit * HEAD_PX;

  const arrow =
    edge.kind === "parent"
      ? 0
      : raised
        ? screenHead
        : Math.min(HEAD_MAX, screenHead);

  const shift =
    located.shift *
    (located.spread === 0
      ? 1
      : Math.min(
          1,
          (Math.min(fromHalf, toHalf) * PARALLEL_RADIUS_SHARE) / located.spread,
        ));

  return located.lane === null
    ? [
        clipDirectedEdge(
          {
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            fromHalf,
            toHalf,
          },
          shift,
          arrow,
        ),
      ]
    : routeRow(
        {
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          fromHalf,
          toHalf,
        },
        located.lane,
        Math.min(1.35, Math.max(arrow + style.unit * 4, 0.7)),
        Math.min(0.8, Math.max(style.unit * 10, 0.42)),
      ).map((part) => trace(part, arrow));
}
