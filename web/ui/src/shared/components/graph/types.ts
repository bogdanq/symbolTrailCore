import type { FlowNodeType } from "../flow-node";
import type { ChainRow } from "../../../api/chain/types";

export type CanvasNode = {
  id: string;
  label: string;
  type: FlowNodeType;
  depth?: number;
  file?: string;
  repo?: string;
  folder?: string;
  declKind?: ChainRow["declKind"];
};

export const GRAPH_EDGE_KINDS = [
  "call",
  "result",
  "ref",
  "type",
  "import",
  "reexport",
  "parent",
] as const;

export type CanvasEdge = {
  from: string;
  to: string;
  cycle?: boolean;
  kind?: (typeof GRAPH_EDGE_KINDS)[number];
  site?: { name: string; line: number };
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

export type GraphTrace = "symbol" | "map";

export type GraphCanvasProps = {
  className?: string;
  layout: "graph" | "folders" | "heat";
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  heat?: HeatPoint[];
  home?: GraphHome;
  trace?: GraphTrace;
  selected: string | null;
  onSelect: (id: string) => void;
};

export type SceneData = {
  layout: GraphCanvasProps["layout"];
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  heat: readonly HeatPoint[];
  trace?: GraphTrace;
};
