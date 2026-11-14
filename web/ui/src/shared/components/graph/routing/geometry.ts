import type { RowEnd } from "./types";

const PARALLEL_GAP = 0.18;

export function parallelShift(index: number, total: number): number {
  if (total < 2) {
    return 0;
  }

  return (index - (total - 1) / 2) * PARALLEL_GAP;
}

export function shiftLine(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  shift: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);

  if (len === 0 || shift === 0) {
    return { x1: fromX, y1: fromY, x2: toX, y2: toY };
  }

  const px = (-dy / len) * shift;
  const py = (dx / len) * shift;

  return {
    x1: fromX + px,
    y1: fromY + py,
    x2: toX + px,
    y2: toY + py,
  };
}

export type DirectedEnds = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tipX: number;
  tipY: number;
  angle: number;
  head: number;
};

const MIN_SPAN = 0.04;
const MAX_SHIFT_SHARE = 0.9;

export function clipDirectedEdge(
  edge: RowEnd,
  shift: number,
  arrow: number,
): DirectedEnds | null {
  const { fromX, fromY, toX, toY, fromHalf, toHalf } = edge;
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);

  if (len < 1e-6) {
    return null;
  }

  const ux = dx / len;
  const uy = dy / len;
  const maxShift = Math.max(0, Math.min(fromHalf, toHalf) * MAX_SHIFT_SHARE);
  const offset = Math.max(-maxShift, Math.min(shift, maxShift));

  const shifted = shiftLine(
    fromX,
    fromY,
    toX,
    toY,
    offset,
  );

  const fromInset = Math.sqrt(
    Math.max(0, fromHalf * fromHalf - offset * offset),
  );

  const toInset = Math.sqrt(Math.max(0, toHalf * toHalf - offset * offset));
  const startX = shifted.x1 + ux * fromInset;
  const startY = shifted.y1 + uy * fromInset;
  const tipX = shifted.x2 - ux * toInset;
  const tipY = shifted.y2 - uy * toInset;
  const span = (tipX - startX) * ux + (tipY - startY) * uy;

  if (span <= MIN_SPAN) {
    return null;
  }

  const head = Math.min(Math.max(arrow, 0), span * 0.45);

  return {
    x1: startX,
    y1: startY,
    x2: tipX - ux * head,
    y2: tipY - uy * head,
    tipX,
    tipY,
    angle: Math.atan2(uy, ux),
    head,
  };
}
