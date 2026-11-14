import { Color, SRGBColorSpace } from "three";
import type { FlowRole } from "../../flow-node";
import { flowNode } from "../../flow-node";
import type { GraphEdgeStyle } from "../../graph-edges";
import type { CanvasEdge } from "../types";
import { GraphModel } from "../model";
import { heatRgb } from "../layout/heat";

type NodePaint = { color: Color; scale: number };

const REST_NODE_Z = 0;
const RAISED_NODE_Z = 0.4;

export class GraphAppearance {
  private readonly color = new Color();
  private readonly paints = new Map<string, NodePaint>();
  private readonly edgeInk = new Color(0x94a3b8);
  private readonly cycleInk = new Color(0xc2410c);
  private readonly dimEdgeInk = new Color(0xe2e8f0);
  private readonly dimCycleInk = new Color(0xfed7aa);

  constructor(private readonly model: GraphModel) {}

  nodeZ(id: string): number {
    const role = this.model.visualRole(id);

    if (role === "idle" || role === "dim") {
      return REST_NODE_Z;
    }

    return RAISED_NODE_Z;
  }

  nodeScale(id: string): number {
    return this.nodePaint(id).scale;
  }

  nodeColor(id: string): Color {
    const role = this.model.visualRole(id);

    if (this.model.data.layout === "heat" && role !== "selected") {
      const point = this.model.heat.get(id);

      if (point) {
        const rgb = heatRgb(point, this.model.maxShas);

        return this.color.setRGB(
          rgb[0],
          rgb[1],
          rgb[2],
          SRGBColorSpace,
        );
      }
    }

    return this.nodePaint(id).color;
  }

  nodePaint(id: string, role: FlowRole = this.model.visualRole(id)): NodePaint {
    const type = this.model.catalog.get(id)?.type ?? "file";
    const key = `${type}:${role}`;
    const cached = this.paints.get(key);

    if (cached !== undefined) return cached;

    const paint = flowNode({ label: "", type, role });
    const [r, g, b] = paint.color;

    const value: NodePaint = {
      color: new Color().setRGB(
        r,
        g,
        b,
        SRGBColorSpace,
      ),
      scale: paint.scale,
    };

    this.paints.set(key, value);

    return value;
  }

  edgePaint(edge: CanvasEdge): Color {
    const active = this.model.active;
    const idle = edge.cycle ? this.cycleInk : this.edgeInk;

    if (active === null) return idle;

    const outgoing = edge.from === active;
    const incoming = edge.to === active;

    if (!outgoing && !incoming) {
      return edge.cycle ? this.dimCycleInk : this.dimEdgeInk;
    }

    const neighbor = outgoing ? edge.to : edge.from;
    const role = outgoing && incoming ? "both" : outgoing ? "out" : "in";

    return this.nodePaint(neighbor, role).color;
  }

  edgeStyle(unit: number): GraphEdgeStyle {
    return {
      unit,
      selected: this.model.active,
      scale: (id) => this.nodeScale(id),
      paint: (edge) => this.edgePaint(edge),
    };
  }
}
