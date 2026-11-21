import { flowNode } from "../../flow-node";
import type { LabelBox } from "../../graph-labels";
import type { LayoutFrame, LayoutPoint } from "../layout/types";
import type { GraphModel } from "../model";
import type { GraphAppearance } from "../rendering/appearance";
import { inRange, type LabelViewport } from "./viewport";

const LABEL_MIN_DIAMETER = 18;
const LABEL_MAX_WIDTH = 220;
const LABEL_VIEW_PADDING = 8;
const FRAME_MIN_WIDTH = 72;
const FRAME_MIN_HEIGHT = 22;
const FRAME_TEXT_PADDING = 10;
const FRAME_VIEW_MARGIN = 0.05;
const LABEL_PRIORITY = { neighbor: 1, frame: 2, idle: 3, dim: 4 } as const;

export type VisibleLabel = {
  text: string;
  x: number;
  y: number;
  color: string;
  frame: boolean;
  maxWidth: number;
  radius: number;
  priority: number;
  required: boolean;
};

export type FrameAnchor = { x: number; y: number; frame: LayoutFrame };

type ProjectedNode = {
  point: LayoutPoint;
  x: number;
  y: number;
  radius: number;
};

function nodeLabel(
  node: ProjectedNode,
  model: GraphModel,
  view: LabelViewport,
): VisibleLabel | null {
  const { point, x, y, radius } = node;
  const required = point.id === model.active;

  if (radius * 2 < LABEL_MIN_DIAMETER && !required) return null;

  const source = model.catalog.get(point.id);
  const label = source?.label ?? point.id;
  const role = model.visualRole(point.id);
  const paint = flowNode({ label, type: source?.type ?? "file", role });

  return {
    text:
      typeof source?.depth === "number" ? `${label} ${source.depth}` : label,
    x,
    y,
    color: paint.label,
    frame: false,
    maxWidth: Math.max(
      0,
      Math.min(
        required ? view.width : LABEL_MAX_WIDTH,
        view.width - LABEL_VIEW_PADDING,
      ),
    ),
    radius,
    priority:
      role === "dim"
        ? LABEL_PRIORITY.dim
        : role === "idle"
          ? LABEL_PRIORITY.idle
          : LABEL_PRIORITY.neighbor,
    required,
  };
}

function frameLabel(
  anchor: FrameAnchor,
  view: LabelViewport,
): VisibleLabel | null {
  const { frame } = anchor;
  const pixelW = (frame.w / view.worldH) * view.height;
  const pixelH = (frame.h / view.worldH) * view.height;

  if (pixelW < FRAME_MIN_WIDTH || pixelH < FRAME_MIN_HEIGHT) return null;

  const position = view.project(anchor, FRAME_VIEW_MARGIN);

  if (position === null) return null;

  return {
    text: frame.label,
    ...position,
    color: frame.kind === "file" ? "#2563eb" : "#1d4ed8",
    frame: true,
    maxWidth: Math.max(
      0,
      Math.min(pixelW - FRAME_TEXT_PADDING, view.width - LABEL_VIEW_PADDING),
    ),
    radius: 0,
    priority: LABEL_PRIORITY.frame,
    required: false,
  };
}

export function visibleLabels(input: {
  points: readonly LayoutPoint[];
  frames: readonly FrameAnchor[];
  model: GraphModel;
  appearance: GraphAppearance;
  view: LabelViewport;
}): { visible: VisibleLabel[]; obstacles: LabelBox[] } {
  const { points, frames, model, appearance, view } = input;
  const visible: VisibleLabel[] = [];
  const obstacles: LabelBox[] = [];

  if (view.width <= 0 || view.height <= 0) return { visible, obstacles };

  for (const point of inRange(
    points,
    view.left,
    view.right,
  )) {
    if (point.y < view.bottom || point.y > view.top) continue;

    const position = view.project(point);

    if (position === null) continue;

    const radius =
      ((point.span * appearance.nodeScale(point.id)) / 2 / view.worldH) *
      view.height;

    obstacles.push({
      x: position.x - radius,
      y: position.y - radius,
      w: radius * 2,
      h: radius * 2,
    });

    const label = nodeLabel(
      { point, ...position, radius },
      model,
      view,
    );

    if (label !== null) visible.push(label);
  }

  const margin = (view.worldW * FRAME_VIEW_MARGIN) / 2;

  for (const anchor of inRange(
    frames,
    view.left - margin,
    view.right + margin,
  )) {
    const label = frameLabel(anchor, view);

    if (label !== null) visible.push(label);
  }

  return { visible, obstacles };
}
