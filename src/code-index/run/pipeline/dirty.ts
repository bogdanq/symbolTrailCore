import type { Node, OutEdge } from "../../file-graph/types.ts";
import { outEdgesChanged } from "../../../sqlite/store.ts";

export function exportDirtyIds(
  fileMap: Record<string, Node>,
  factDirty: ReadonlySet<string>,
): string[] {
  const dirty: string[] = [];
  for (const [id, node] of Object.entries(fileMap)) {
    if (factDirty.has(id)) continue;
    const reexports = node.out.filter((e) => e.kind === "reexport");
    if (reexports.length === 0) continue;
    if (reexports.some((e) => factDirty.has(e.to))) dirty.push(id);
  }
  return dirty;
}

export function edgeDirtyIds(
  fileMap: Record<string, Node>,
  storedOut: Record<string, OutEdge[]>,
): string[] {
  return Object.keys(fileMap).filter((id) =>
    outEdgesChanged(storedOut[id], fileMap[id]?.out ?? []),
  );
}
