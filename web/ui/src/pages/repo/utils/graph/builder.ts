import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import type { DirectoryTarget } from "../../types/directory";
import type { RepoGraph } from "./types";

export class RepoGraphBuilder {
  readonly nodes = new Map<string, CanvasNode>();
  readonly edges: CanvasEdge[] = [];
  readonly directories = new Map<string, DirectoryTarget>();
  private readonly seen = new Set<string>();

  addNode(node: CanvasNode): void {
    if (!this.nodes.has(node.id)) this.nodes.set(node.id, node);
  }

  addEdge(
    from: string,
    to: string,
    kind: CanvasEdge["kind"],
    site?: CanvasEdge["site"],
  ): void {
    const key = `${from}\0${to}\0${kind}`;

    if (this.seen.has(key)) return;

    this.seen.add(key);

    this.edges.push({
      from,
      to,
      kind,
      ...(site === undefined ? {} : { site }),
    });
  }

  build(): RepoGraph {
    return {
      nodes: [...this.nodes.values()],
      edges: this.edges,
      directories: this.directories,
    };
  }
}
