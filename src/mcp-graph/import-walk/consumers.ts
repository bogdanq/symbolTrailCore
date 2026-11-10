import type { InEdge, Node } from "../../code-index/file-graph";
import type { FileMap } from "../types";
import { ImportConsumerCollection } from "./collection";
import { broughtNames, matchingExportNames } from "./names";
import type { ExportMatcher, ImportConsumer } from "./types";

/** Потребители import; barrel с kind reexport в список не входят. */
export function importConsumers(
  fileMap: FileMap,
  targetId: string,
  symbol?: string,
  matchesExport?: ExportMatcher,
): ImportConsumer[] {
  const consumers = new ImportConsumerCollection(targetId);
  const seenBarrel = new Set<string>([targetId]);
  const queue = [targetId];

  const takeImport = (node: Node, edge: InEdge) => {
    if (edge.kind !== "import") return;

    if (edge.sideEffect) {
      if (!symbol) consumers.add(edge, []);

      return;
    }

    const names = broughtNames(
      node,
      edge,
      targetId,
      symbol,
      matchesExport,
    );

    if (names.length === 0 && (symbol || node.id !== targetId)) return;

    consumers.add(edge, names);
  };

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const node = fileMap[queue[cursor]!];

    if (!node) continue;

    for (const edge of node.in) {
      if (edge.kind === "reexport") {
        if (!seenBarrel.has(edge.from)) {
          seenBarrel.add(edge.from);
          queue.push(edge.from);
        }

        continue;
      }

      takeImport(node, edge);
    }
  }

  for (const node of Object.values(fileMap)) {
    if (seenBarrel.has(node.id)) continue;

    const names = matchingExportNames(
      node,
      targetId,
      symbol,
      matchesExport,
    );

    if (names.length === 0) continue;

    seenBarrel.add(node.id);

    for (const edge of node.in) takeImport(node, edge);
  }

  return consumers.rows();
}
