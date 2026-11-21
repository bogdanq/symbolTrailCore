import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import type { DirectoryTarget } from "../../types/directory";

export type RepoGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  directories?: ReadonlyMap<string, DirectoryTarget>;
};

export type Span = {
  symbol: string;
  lineStart: number;
  lineEnd: number;
};

export type DeclIndex = {
  spans: Map<string, Span[]>;
  names: Map<string, string>;
  files: Map<string, string>;
};

export type Door = {
  id: string;
  name: string;
  file: string;
};
