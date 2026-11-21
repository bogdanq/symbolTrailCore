import type { FlowNodeType } from "../flow-node";

export type CanvasNode = {
  id: string;
  label: string;
  type: FlowNodeType;
  depth?: number;
  file?: string;
  repo?: string;
  folder?: string;
};

export type CanvasEdge = {
  from: string;
  to: string;
  cycle?: boolean;
};

export type HeatPoint = {
  id: string;
  label: string;
  lines: number | null;
  shas: number;
  size: number | null;
};

export type GraphHome = {
  id: string;
  kind: "node" | "folder";
};

export type GraphCanvasProps = {
  className?: string;
  layout: "graph" | "folders" | "heat";
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  heat?: HeatPoint[];
  home?: GraphHome;
  selected: string | null;
  onSelect: (id: string) => void;
};

export type SceneData = {
  layout: GraphCanvasProps["layout"];
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  heat: readonly HeatPoint[];
};
