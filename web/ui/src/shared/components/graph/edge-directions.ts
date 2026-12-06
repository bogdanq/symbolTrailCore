import type { CanvasEdge } from "./types";

export const EDGE_DIRECTIONS = {
  in: { color: "#b45309", label: "входящие" },
  out: { color: "#0f766e", label: "исходящие" },
  both: { color: "#6d28d9", label: "в обе стороны" },
} as const;

export type EdgeDirection = keyof typeof EDGE_DIRECTIONS;

export function edgeDirection(
  { from, to }: CanvasEdge,
  node: string | null,
): EdgeDirection | null {
  if (node === null) return null;

  if (to === node) return from === node ? "both" : "in";

  return from === node ? "out" : null;
}
