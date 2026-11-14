import { PlaneGeometry, type Scene } from "three";
import type { CanvasEdge } from "./graph/types";
import type { LayoutPoint } from "./graph/layout/types";
import type {
  EdgeMesh,
  GraphEdgeStyle,
  LocatedEdge,
  Segment,
} from "./graph/rendering/edge-types";
import { locateEdges } from "./graph/rendering/edge-data";
import { edgeSegments } from "./graph/rendering/edge-path";
import {
  arrowGeometry,
  createEdgeMesh,
  writeEdgeMatrix,
} from "./graph/rendering/edge-mesh";
import { disposeInstance } from "./graph/rendering/resources";

export type { GraphEdgeStyle } from "./graph/rendering/edge-types";

const REST_SHAFT_Z = -0.16;
const REST_ARROW_Z = -0.08;
const RAISED_SHAFT_Z = 1.15;
const RAISED_ARROW_Z = 1.3;
const SHAFT_PX = 1;
const SHAFT_MAX = 0.045;
const ACTIVE_EDGE_SCALE = 1.6;

export class GraphEdges {
  private points: readonly LayoutPoint[] = [];
  private edges: readonly CanvasEdge[] = [];
  private located: LocatedEdge[] = [];
  private byNode = new Map<string, number[]>();
  private shafts: EdgeMesh | null = null;
  private heads: EdgeMesh | null = null;
  private unit = NaN;
  private selected: string | null = null;

  constructor(private readonly scene: Scene) {}

  setData(points: readonly LayoutPoint[], edges: readonly CanvasEdge[]): void {
    if (this.points === points && this.edges === edges) return;

    this.dispose();
    this.points = points;
    this.edges = edges;
    const data = locateEdges(points, edges);
    this.located = data.located;
    this.byNode = data.byNode;

    this.shafts = createEdgeMesh(
      this.scene,
      new PlaneGeometry(1, 1),
      data.shafts,
    );

    this.heads = createEdgeMesh(
      this.scene,
      arrowGeometry(),
      this.located.length,
    );
  }

  refresh(
    style: GraphEdgeStyle,
    changed: ReadonlySet<string> = new Set(),
  ): void {
    const all = style.unit !== this.unit;
    const geometry = all ? this.located : this.related(changed);

    const allColors =
      all || (this.selected === null) !== (style.selected === null);

    const colors = allColors
      ? this.located
      : this.related(
          new Set([this.selected, style.selected].filter((id) => id !== null)),
        );

    for (const located of geometry)
      this.writeGeometry(
        located,
        style,
        all,
      );

    for (const located of colors) {
      const color = style.paint(located.edge);
      const count = located.lane === null ? 1 : 3;

      for (let offset = 0; offset < count; offset += 1) {
        this.shafts?.setColorAt(located.shaft + offset, color);

        if (!allColors)
          this.shafts?.instanceColor?.addUpdateRange(
            (located.shaft + offset) * 3,
            3,
          );
      }

      this.heads?.setColorAt(located.head, color);

      if (!allColors)
        this.heads?.instanceColor?.addUpdateRange(located.head * 3, 3);
    }

    for (const mesh of [this.shafts, this.heads]) {
      if (mesh === null) continue;

      if (geometry.length > 0) {
        if (all) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        }

        mesh.instanceMatrix.needsUpdate = true;
      }

      if (colors.length > 0 && mesh.instanceColor) {
        if (allColors) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
        }

        mesh.instanceColor.needsUpdate = true;
      }
    }

    this.unit = style.unit;
    this.selected = style.selected;
  }

  dispose(): void {
    for (const mesh of [this.shafts, this.heads]) {
      if (mesh !== null) disposeInstance(mesh);
    }

    this.shafts = null;
    this.heads = null;
    this.located = [];
    this.byNode.clear();
    this.points = [];
    this.edges = [];
    this.unit = NaN;
  }

  private related(ids: ReadonlySet<string>): LocatedEdge[] {
    const indexes = new Set<number>();

    for (const id of ids) {
      for (const index of this.byNode.get(id) ?? []) indexes.add(index);
    }

    return [...indexes].map((index) => this.located[index]);
  }

  private writeGeometry(
    located: LocatedEdge,
    style: GraphEdgeStyle,
    all: boolean,
  ): void {
    const parts = edgeSegments(located, style);
    const { edge } = located;

    const raised =
      style.selected !== null &&
      (edge.from === style.selected || edge.to === style.selected);

    const thicknessScale = raised ? ACTIVE_EDGE_SCALE : 1;
    const width = Math.min(SHAFT_MAX, style.unit * SHAFT_PX) * thicknessScale;

    let head: Segment | null = null;

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];

      if (part !== null && part.head > 0) head = part;

      const length =
        part === null ? 0 : Math.hypot(part.x2 - part.x1, part.y2 - part.y1);

      writeEdgeMatrix(
        this.shafts,
        located.shaft + index,
        {
          x: part === null ? 0 : (part.x1 + part.x2) / 2,
          y: part === null ? 0 : (part.y1 + part.y2) / 2,
          angle: part?.angle ?? 0,
          w: part === null ? 0 : Math.max(length, 0.001),
          h: width,
          z: raised ? RAISED_SHAFT_Z : REST_SHAFT_Z,
        },
        all,
      );
    }

    writeEdgeMatrix(
      this.heads,
      located.head,
      {
        x: head === null ? 0 : (head.x2 + head.tipX) / 2,
        y: head === null ? 0 : (head.y2 + head.tipY) / 2,
        angle: head?.angle ?? 0,
        w: head?.head ?? 0,
        h: (head?.head ?? 0) * thicknessScale,
        z: raised ? RAISED_ARROW_Z : REST_ARROW_Z,
      },
      all,
    );
  }
}
