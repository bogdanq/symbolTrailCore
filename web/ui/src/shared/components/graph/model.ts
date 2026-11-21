import type { CanvasNode, HeatPoint, SceneData } from "./types";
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
  incoming = new Set<string>();
  outgoing = new Set<string>();

  get active(): string | null {
    return this.hovered ?? this.selected;
  }

  setData(data: SceneData): void {
    this.data = data;
    this.indexData();
    this.indexNeighborhood();
  }

  affected(): Set<string> {
    const ids = new Set([...this.incoming, ...this.outgoing]);

    if (this.active !== null) ids.add(this.active);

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
    if (this.active === null) {
      return "idle";
    }

    if (id === this.active) {
      return "selected";
    }

    const incoming = this.incoming.has(id);
    const outgoing = this.outgoing.has(id);

    if (incoming && outgoing) {
      return "both";
    }

    if (incoming) {
      return "in";
    }

    if (outgoing) {
      return "out";
    }

    return "dim";
  }

  indexNeighborhood(): void {
    this.incoming = new Set();
    this.outgoing = new Set();
    const selected = this.active;

    if (selected === null) {
      return;
    }

    for (const edge of this.data.edges) {
      if (edge.to === selected && edge.from !== selected) {
        this.incoming.add(edge.from);
      }

      if (edge.from === selected && edge.to !== selected) {
        this.outgoing.add(edge.to);
      }
    }
  }
}
