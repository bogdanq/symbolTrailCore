export const CROSS_PAD = 0.15;

export type RowEnd = {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromHalf: number;
  toHalf: number;
};

export type LinePart = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  arrow: boolean;
};

export type Span = {
  index: number;
  left: number;
  right: number;
  y: number;
  toX: number;
  toY: number;
};

export type Bus = {
  indexes: number[];
  left: number;
  right: number;
  y: number;
};

export const ROW_SLACK = 0.25;
