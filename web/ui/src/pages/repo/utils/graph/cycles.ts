import type { FileSlice } from "@/api/files/types";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import { nodeId } from "@/shared/utils/node-id";
import { cycleEdgeKeys } from "@/shared/utils/cycles";
import { inPrefix } from "../prefix";
import { testNodeIds } from "./visibility";
import { RepoGraphBuilder } from "./builder";
import type { RepoGraph } from "./types";

function fileGraph(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  hideTest: boolean,
): RepoGraphBuilder {
  const graph = new RepoGraphBuilder();
  const hidden = hideTest ? testNodeIds(files) : null;

  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) {
      continue;
    }

    const from = nodeId(repo, file.id);

    if (hidden !== null && hidden.has(from)) {
      continue;
    }

    graph.addNode({
      id: from,
      type: "file",
      label: file.id,
      file: file.id,
    });

    for (const edge of file.out) {
      if (edge.kind !== "import" && edge.kind !== "reexport") {
        continue;
      }

      const targetRepo = edge.repo ?? file.repo;
      const to = nodeId(targetRepo, edge.to);

      if (hidden !== null && hidden.has(to)) {
        continue;
      }

      if (!graph.nodes.has(to)) {
        graph.addNode({
          id: to,
          type: "file",
          label: edge.to,
          file: edge.to,
        });
      }

      graph.addEdge(
        from,
        to,
        edge.kind,
      );
    }
  }

  return graph;
}

export function cycleView(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  hideTest: boolean,
): RepoGraph {
  const graph = fileGraph(
    repo,
    prefix,
    files,
    hideTest,
  );

  const cycles = cycleEdgeKeys(graph.edges);
  const edges: CanvasEdge[] = [];
  const keep = new Set<string>();

  for (const edge of graph.edges) {
    const key = `${edge.from}\0${edge.to}`;

    if (!cycles.has(key)) {
      continue;
    }

    keep.add(edge.from);
    keep.add(edge.to);

    edges.push({
      ...edge,
      cycle: true,
    });
  }

  const cycleNodes: CanvasNode[] = [];

  for (const node of graph.nodes.values()) {
    if (!keep.has(node.id)) {
      continue;
    }

    cycleNodes.push(node);
  }

  return { nodes: cycleNodes, edges };
}
