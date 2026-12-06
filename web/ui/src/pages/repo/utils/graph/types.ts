import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import type { DirectoryTarget } from "../../types/directory";

export type RepoGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  directories?: ReadonlyMap<string, DirectoryTarget>;
};

export type Door = {
  id: string;
  name: string;
  file: string;
};
