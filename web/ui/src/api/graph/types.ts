import type { ChainRow } from "../chain/types";
import type { FileHead } from "../files/types";
import type { HeatRow } from "../heat/types";
import type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
} from "@/shared/components/graph-canvas";

export type GraphQuery = {
  kind: string;
  repo?: string;
  file?: string;
  symbol?: string;
  prefix?: string;
  hideTest?: boolean;
};

export type GraphPage = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  heat: HeatPoint[];
  layout: "graph" | "folders" | "heat";
  totalNodes: number;
  totalEdges: number;
  cycles: number;
};

export type NodeDetail = {
  file: FileHead | null;
  decl: ChainRow | null;
  directory: { repo: string; path: string } | null;
  heat: HeatRow | null;
  fanIn: number;
  fanOut: number;
  testCalls: number;
  callers: number;
  dead: boolean;
};
