import type { CanvasEdge, CanvasNode, HeatPoint, SceneData } from "./types";
import type { FlowRole } from "../flow-node";
import { maxCommits } from "./layout/heat";

const EMPTY_SCENE: SceneData = {
  layout: "graph",
  nodes: [],
  edges: [],
  heat: [],
};

export class GraphModel {
  data: SceneData = EMPTY_SCENE;
  catalog = new Map<string, CanvasNode>();
  heat = new Map<string, HeatPoint>();
  maxShas = 0;
  selected: string | null = null;
  hovered: string | null = null;
  private readonly byFrom = new Map<string, CanvasEdge[]>();
  private readonly byTo = new Map<string, CanvasEdge[]>();
  private readonly incoming = new Set<string>();
  private readonly outgoing = new Set<string>();
  private readonly context = new Set<string>();

  get active(): string | null {
    if (this.hovered !== null) return this.hovered;

    return this.selected !== null && this.catalog.has(this.selected)
      ? this.selected
      : null;
  }

  setData(data: SceneData): void {
    this.data = data;
    this.indexData();
    this.byFrom.clear();
    this.byTo.clear();

    for (const edge of data.edges) {
      const outgoing = this.byFrom.get(edge.from) ?? [];
      const incoming = this.byTo.get(edge.to) ?? [];
      outgoing.push(edge);
      incoming.push(edge);
      this.byFrom.set(edge.from, outgoing);
      this.byTo.set(edge.to, incoming);
    }

    this.indexNeighborhood();
  }

  affected(): Set<string> {
    const ids = new Set([...this.incoming, ...this.outgoing, ...this.context]);

    if (this.active !== null) ids.add(this.active);

    if (this.selected !== null) ids.add(this.selected);

    return ids;
  }

  private indexData(): void {
    this.catalog = new Map();
    this.heat = new Map();
    this.maxShas = maxCommits(this.data.heat);

    for (const point of this.data.heat) {
      if (this.heat.has(point.id)) {
        continue;
      }

      this.heat.set(point.id, point);
    }

    if (this.data.layout === "heat") {
      for (const point of this.data.heat) {
        if (this.catalog.has(point.id)) {
          continue;
        }

        this.catalog.set(point.id, {
          id: point.id,
          label: point.label,
          type: "file",
        });
      }

      return;
    }

    for (const node of this.data.nodes) {
      if (this.catalog.has(node.id)) {
        continue;
      }

      this.catalog.set(node.id, node);
    }
  }

  visualRole(id: string): FlowRole {
    const role = this.nodeRole(id);

    if (this.data.layout === "heat" && role !== "selected") {
      return "idle";
    }

    return role;
  }

  private nodeRole(id: string): FlowRole {
    const active = this.active;

    if (active === null) {
      return "idle";
    }

    if (id === this.selected) return "selected";

    if (id === active) return "hovered";

    if (this.incoming.has(id) || this.outgoing.has(id)) return "neighbor";

    return this.context.has(id) ? "idle" : "dim";
  }

  indexNeighborhood(): void {
    this.incoming.clear();
    this.outgoing.clear();
    this.context.clear();
    const active = this.active;

    if (active === null) return;

    const directions = [
      { edges: this.byTo.get(active), end: "from", neighbors: this.incoming },
      { edges: this.byFrom.get(active), end: "to", neighbors: this.outgoing },
    ] as const;

    for (const { edges, end, neighbors } of directions) {
      for (const edge of edges ?? []) {
        const neighbor = edge[end];

        if (neighbor === active) continue;

        const nodes = edge.kind === "parent" ? this.context : neighbors;
        nodes.add(neighbor);
      }
    }
  }
}
