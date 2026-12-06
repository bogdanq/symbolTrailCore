import { flowNode } from "../../flow-node";
import type { LabelBox } from "../../graph-labels";
import { DECL_TYPE_LABELS } from "../decl-types";
import type { LayoutFrame, LayoutPoint } from "../layout/types";
import type { GraphModel } from "../model";
import type { EdgeAnchor } from "../rendering/edge-types";
import { inRange, type LabelViewport } from "./viewport";

const LABEL_MIN_DIAMETER = 12;
const NEIGHBOR_MIN_DIAMETER = 10;
const DIM_MIN_DIAMETER = 20;
const LABEL_MAX_WIDTH = 220;
const LABEL_VIEW_PADDING = 8;
const MARKER_GAP = 4;
const FRAME_MIN_VISIBLE_HEIGHT = 18;
const FRAME_TEXT_PADDING = 10;
const FRAME_LABEL_MIN_WIDTH = 120;
const EDGE_LABEL_MIN_SPAN = 48;
const EDGE_LABEL_POINTS = [0.5, 0.25, 0.75];

export const LABEL_PRIORITY = {
  selected: 0,
  hovered: 1,
  neighbor: 2,
  folder: 3,
  frame: 4,
  edge: 5,
  idle: 6,
  dim: 7,
} as const;

export type VisibleLabel = {
  text: string;
  x: number;
  y: number;
  color: string;
  frame?: true;
  maxWidth: number;
  radius: number;
  priority: number;
  required: boolean;
  glyph?: string;
  edge?: boolean;
  edgePoints?: readonly { x: number; y: number }[];
};

export type FrameAnchor = { x: number; y: number; frame: LayoutFrame };

export type LabelMarker = {
  x: number;
  y: number;
  radius: number;
};

function nodeLabel(
  id: string,
  marker: LabelMarker,
  model: GraphModel,
  view: LabelViewport,
  previewed: boolean,
): VisibleLabel | null {
  const selected = id === model.selected;
  const hovered = id === model.hovered;
  const required = selected || hovered || previewed;
  const role = model.visualRole(id);

  const minDiameter =
    role === "neighbor"
      ? NEIGHBOR_MIN_DIAMETER
      : role === "dim"
        ? DIM_MIN_DIAMETER
        : LABEL_MIN_DIAMETER;

  if (!required && marker.radius * 2 < minDiameter) {
    return null;
  }

  const source = model.catalog.get(id);
  const labelRole = hovered && !selected ? "hovered" : role;

  const priorityRole =
    previewed && !selected && !hovered ? "neighbor" : labelRole;

  return {
    ...marker,
    text: source?.label ?? id,
    glyph:
      source?.declKind === undefined
        ? undefined
        : DECL_TYPE_LABELS[source.declKind].prefix,
    color: flowNode(labelRole).label,
    maxWidth: Math.max(
      0,
      Math.min(
        selected ? view.width : LABEL_MAX_WIDTH,
        view.width - LABEL_VIEW_PADDING,
      ),
    ),
    priority: LABEL_PRIORITY[priorityRole],
    required,
  };
}

function edgeLabel(
  edge: EdgeAnchor,
  view: LabelViewport,
  required: boolean,
): VisibleLabel | null {
  const dx = edge.x2 - edge.x1;
  const dy = edge.y2 - edge.y1;
  const length = Math.hypot(dx, dy) * (view.height / view.worldH);

  if (!required && length < EDGE_LABEL_MIN_SPAN) return null;

  const edgePoints = EDGE_LABEL_POINTS.flatMap((part) => {
    const position = view.project({
      x: edge.x1 + dx * part,
      y: edge.y1 + dy * part,
    });

    return position === null ? [] : [position];
  });

  const [anchor] = edgePoints;

  if (anchor === undefined) return null;

  return {
    ...anchor,
    text: edge.text,
    color: "#334155",
    edge: true,
    edgePoints,
    maxWidth: Math.min(LABEL_MAX_WIDTH, view.width - LABEL_VIEW_PADDING),
    radius: 0,
    priority: LABEL_PRIORITY.edge,
    required,
  };
}

function frameLabel(
  anchor: FrameAnchor,
  view: LabelViewport,
): VisibleLabel | null {
  const { frame } = anchor;
  const pixelW = (frame.w / view.worldW) * view.width;
  const pixelH = (frame.h / view.worldH) * view.height;
  const x = ((anchor.x - view.left) / view.worldW) * view.width;
  const y = ((view.top - anchor.y) / view.worldH) * view.height;
  const height = Math.min(pixelH, view.height - y);
  const file = frame.kind === "file";

  if (y < 0 || height < Math.min(FRAME_MIN_VISIBLE_HEIGHT, pixelH / 2)) {
    return null;
  }

  const textWidth = pixelW - FRAME_TEXT_PADDING;

  return {
    text: frame.label,
    x,
    y,
    color: file ? "#2563eb" : "#1d4ed8",
    frame: true,
    maxWidth: Math.max(
      0,
      Math.min(
        file ? textWidth : Math.max(textWidth, FRAME_LABEL_MIN_WIDTH),
        view.width - LABEL_VIEW_PADDING,
      ),
    ),
    radius: 0,
    priority:
      frame.kind === "folder" ? LABEL_PRIORITY.folder : LABEL_PRIORITY.frame,
    required: false,
  };
}

export function visibleLabels(input: {
  points: readonly LayoutPoint[];
  frames: readonly FrameAnchor[];
  model: GraphModel;
  view: LabelViewport;
  edges: readonly EdgeAnchor[];
  preview: ReadonlySet<string> | null;
}): {
  visible: VisibleLabel[];
  obstacles: LabelBox[];
  selected: LabelMarker | null;
  hovered: LabelMarker | null;
} {
  const { points, frames, model, view, edges, preview } = input;
  const visible: VisibleLabel[] = [];
  const obstacles: LabelBox[] = [];
  let selected: LabelMarker | null = null;
  let hovered: LabelMarker | null = null;

  if (view.width <= 0 || view.height <= 0) {
    return { visible, obstacles, selected, hovered };
  }

  const pixelsPerUnit = view.height / view.worldH;

  function addNode(point: LayoutPoint, margin = 0): void {
    const position = view.project(point, margin);

    if (position === null) return;

    const marked = point.id === model.selected || point.id === model.hovered;
    const radius = (point.span / 2) * pixelsPerUnit + (marked ? MARKER_GAP : 0);
    const marker = { ...position, radius };

    if (point.id === model.selected) selected = marker;

    else if (point.id === model.hovered) hovered = marker;

    obstacles.push({
      x: position.x - radius,
      y: position.y - radius,
      w: radius * 2,
      h: radius * 2,
    });

    const label = nodeLabel(
      point.id,
      marker,
      model,
      view,
      preview?.has(point.id) ?? false,
    );

    if (label !== null) visible.push(label);
  }

  for (const point of inRange(
    points,
    view.left,
    view.right,
  )) {
    if (point.y >= view.bottom && point.y <= view.top) addNode(point);
  }

  const hoveredMarker = model.hovered === model.selected ? selected : hovered;

  if (model.hovered !== null && hoveredMarker === null) {
    const point = points.find(({ id }) => id === model.hovered);

    if (point !== undefined) {
      const dx = Math.max(
        view.left - point.x,
        point.x - view.right,
        0,
      );

      const dy = Math.max(
        view.bottom - point.y,
        point.y - view.top,
        0,
      );

      if (Math.hypot(dx, dy) <= point.span / 2) {
        addNode(point, point.span / Math.min(view.worldW, view.worldH));
      }
    }
  }

  for (const anchor of inRange(
    frames,
    view.left,
    view.right,
  )) {
    const label = frameLabel(anchor, view);

    if (label !== null) visible.push(label);
  }

  for (const edge of edges) {
    const label = edgeLabel(
      edge,
      view,
      preview !== null,
    );

    if (label !== null) visible.push(label);
  }

  return { visible, obstacles, selected, hovered };
}
