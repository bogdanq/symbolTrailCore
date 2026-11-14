import type { EdgeIdentity } from "./model.ts";

export function edgeKey(edge: EdgeIdentity): string {
  return JSON.stringify([
    edge.repo ?? "",
    edge.file,
    edge.kind,
    edge.sideEffect ?? false,
    edge.sideEffect ? (edge.line ?? null) : null,
    edge.sideEffect ? (edge.importRange?.column ?? null) : null,
  ]);
}

export function sameEdge(
  file: string,
  edge: Omit<EdgeIdentity, "file">,
  incoming: EdgeIdentity,
): boolean {
  return (
    file === incoming.file &&
    edge.kind === incoming.kind &&
    (edge.repo ?? "") === (incoming.repo ?? "") &&
    edge.sideEffect === incoming.sideEffect &&
    (!incoming.sideEffect ||
      (edge.line === incoming.line &&
        edge.importRange?.column === incoming.importRange?.column))
  );
}
