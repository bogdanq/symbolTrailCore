import { Color, SRGBColorSpace } from "three";
import type { FlowRole } from "../../flow-node";
import { flowNode } from "../../flow-node";
import type { GraphEdgeStyle } from "../../graph-edges";
import type { CanvasEdge } from "../types";
import { EDGE_DIRECTIONS, edgeDirection } from "../edge-directions";
import { GraphModel } from "../model";
import { heatRgb } from "../layout/heat";

export class GraphAppearance {
  private readonly color = new Color();
  private readonly paints = new Map<FlowRole, Color>();
  private readonly edgeInk = new Color(0xd1d5db);
  private readonly cycleInk = new Color(0xfdba74);
  private readonly parentInk = new Color(0x9ca3af);
  private readonly parentCycleInk = new Color(0xc2410c);
  private readonly dimEdgeInk = new Color(0xe5e7eb);
  private readonly dimCycleInk = new Color(0xfed7aa);

  private readonly activeEdgeInk = {
    in: new Color(EDGE_DIRECTIONS.in.color),
    out: new Color(EDGE_DIRECTIONS.out.color),
    both: new Color(EDGE_DIRECTIONS.both.color),
  };

  constructor(private readonly model: GraphModel) {}

  nodeColor(id: string): Color {
    if (this.model.data.layout === "heat") {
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

    const role = this.model.visualRole(id);
    const cached = this.paints.get(role);

    if (cached !== undefined) return cached;

    const value = new Color(flowNode(role).color);
    this.paints.set(role, value);

    return value;
  }

  edgePaint(edge: CanvasEdge): Color {
    const active = this.model.active;

    if (active === null) return edge.cycle ? this.cycleInk : this.edgeInk;

    const direction = edgeDirection(edge, active);

    if (direction === null)
      return edge.cycle ? this.dimCycleInk : this.dimEdgeInk;

    if (edge.kind === "parent")
      return edge.cycle ? this.parentCycleInk : this.parentInk;

    return this.activeEdgeInk[direction];
  }

  edgeStyle(unit: number): GraphEdgeStyle {
    return {
      unit,
      selected: this.model.active,
      raised: (edge) => edgeDirection(edge, this.model.active) !== null,
      scale: () => 1,
      paint: (edge) => this.edgePaint(edge),
    };
  }
}
