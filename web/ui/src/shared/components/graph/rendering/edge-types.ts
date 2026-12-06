import type {
  BufferGeometry,
  Color,
  InstancedMesh,
  MeshBasicMaterial,
} from "three";
import type { CanvasEdge } from "../types";
import type { LayoutPoint } from "../layout/types";
import type { DirectedEnds } from "../routing/geometry";

export type EdgeMesh = InstancedMesh<BufferGeometry, MeshBasicMaterial>;
export type Segment = DirectedEnds;

export type LocatedEdge = {
  edge: CanvasEdge;
  from: LayoutPoint;
  to: LayoutPoint;
  lane: number | null;
  shift: number;
  spread: number;
  shaft: number;
  shaftsPerPart: number;
  head: number;
};

export type GraphEdgeStyle = {
  unit: number;
  selected: string | null;
  scale: (id: string) => number;
  paint: (edge: CanvasEdge) => Color;
  raised?: (edge: CanvasEdge) => boolean;
};

export type EdgeLabelSpan = Pick<Segment, "x1" | "y1" | "x2" | "y2">;

export type EdgeAnchor = EdgeLabelSpan & { text: string };

export type EdgeBox = {
  x: number;
  y: number;
  angle: number;
  w: number;
  h: number;
  z: number;
};
