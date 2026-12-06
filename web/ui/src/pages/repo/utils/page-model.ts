import type {
  CanvasEdge,
  CanvasNode,
  HeatPoint,
} from "@/shared/components/graph-canvas";

import type { RepoCanvas } from "../types/page";
import type { RepoView } from "./address";

export function canvasModel(
  sliceError: unknown,
  waiting: boolean,
  empty: boolean,
  view: RepoView,
  graph: { nodes: CanvasNode[]; edges: CanvasEdge[] },
  points: HeatPoint[],
  selected: string | null,
  onSelect: (id: string) => void,
  onRetry: () => void,
): RepoCanvas {
  if (sliceError) {
    return { status: "error", error: sliceError, onRetry };
  }

  if (waiting) {
    return { status: "pending" };
  }

  if (empty) {
    return { status: "empty" };
  }

  return {
    status: "graph",
    layout: view === "heat" ? "heat" : "graph",
    nodes: view === "heat" ? [] : graph.nodes,
    edges: view === "heat" ? [] : graph.edges,
    heat: view === "heat" ? points : [],
    ...(view === "map" ? { trace: "map" as const } : {}),
    selected,
    onSelect,
  };
}
