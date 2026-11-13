import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Scene,
} from "three";
import type { CanvasEdge } from "./graph-canvas";
import {
  directedEnds,
  parallelShift,
  routeRow,
  rowLanes,
  type LayoutPoint,
  type LinePart,
} from "./graph-layout";

type EdgeMesh = InstancedMesh<BufferGeometry, MeshBasicMaterial>;
type Segment = NonNullable<ReturnType<typeof directedEnds>>;

const REST_SHAFT_Z = -0.16;
const REST_ARROW_Z = -0.08;
const RAISED_SHAFT_Z = 1.15;
const RAISED_ARROW_Z = 1.3;

type LocatedEdge = {
  edge: CanvasEdge;
  from: LayoutPoint;
  to: LayoutPoint;
  lane: number | null;
  shift: number;
  shaft: number;
  head: number;
};

export type GraphEdgeStyle = {
  unit: number;
  selected: string | null;
  scale: (id: string) => number;
  paint: (edge: CanvasEdge) => Color;
};

function pairKey(edge: CanvasEdge): string {
  return edge.from <= edge.to
    ? `${edge.from}\0${edge.to}`
    : `${edge.to}\0${edge.from}`;
}

function arrowGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();

  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0.5, 0, 0, -0.5, -0.32, 0, -0.5, 0.32, 0]),
      3,
    ),
  );

  return geometry;
}

function trace(part: LinePart, arrow: number): Segment | null {
  const dx = part.x2 - part.x1;
  const dy = part.y2 - part.y1;
  const length = Math.hypot(dx, dy);

  if (length < 1e-4) return null;

  const head = part.arrow ? Math.min(Math.max(arrow, 0), length * 0.72) : 0;

  return {
    x1: part.x1,
    y1: part.y1,
    x2: part.x2 - (dx / length) * head,
    y2: part.y2 - (dy / length) * head,
    tipX: part.x2,
    tipY: part.y2,
    angle: Math.atan2(dy, dx),
    head,
  };
}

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
    const at = new Map(points.map((point) => [point.id, point]));

    const usable = edges.filter((edge) => at.has(edge.from) && at.has(edge.to));

    const totals = new Map<string, number>();

    for (const edge of usable) {
      const key = pairKey(edge);
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }

    const ends = usable.map((edge) => {
      const from = at.get(edge.from)!;
      const to = at.get(edge.to)!;

      return {
        fromX: from.x,
        fromY: from.y,
        toX: to.x,
        toY: to.y,
        fromHalf: from.span / 2,
        toHalf: to.span / 2,
      };
    });

    const lanes = rowLanes(ends, points);
    const seen = new Map<string, number>();
    let shafts = 0;

    this.located = usable.map((edge, index) => {
      const key = pairKey(edge);
      const slot = seen.get(key) ?? 0;
      const lane = lanes[index];

      if (lane === null) seen.set(key, slot + 1);

      const shift = parallelShift(slot, totals.get(key) ?? 1);

      const located: LocatedEdge = {
        edge,
        from: at.get(edge.from)!,
        to: at.get(edge.to)!,
        lane,
        shift: edge.from <= edge.to ? shift : -shift,
        shaft: shafts,
        head: index,
      };

      shafts += lane === null ? 1 : 3;

      for (const id of new Set([edge.from, edge.to])) {
        const related = this.byNode.get(id) ?? [];
        related.push(index);
        this.byNode.set(id, related);
      }

      return located;
    });

    this.shafts = this.createMesh(new PlaneGeometry(1, 1), shafts);
    this.heads = this.createMesh(arrowGeometry(), this.located.length);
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
      if (mesh === null) continue;

      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.instanceMatrix.dispose();
      mesh.instanceColor?.dispose();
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

  private createMesh(geometry: BufferGeometry, count: number): EdgeMesh | null {
    if (count === 0) {
      geometry.dispose();

      return null;
    }

    const mesh = new InstancedMesh(
      geometry,
      new MeshBasicMaterial({
        color: 0xffffff,
        side: DoubleSide,
      }),
      count,
    );

    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color());
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    // Глубина каждого экземпляра сохраняет слои рамок и поднятых связей.
    // Общая сфера не нужна: рёбра не участвуют в выборе мышью.
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    return mesh;
  }

  private writeGeometry(
    located: LocatedEdge,
    style: GraphEdgeStyle,
    all: boolean,
  ): void {
    const { from, to, edge } = located;
    const fromHalf = (from.span * style.scale(edge.from)) / 2;
    const toHalf = (to.span * style.scale(edge.to)) / 2;
    const arrow = Math.min(0.62, Math.max(0.26, style.unit * 13));
    const width = Math.min(0.09, Math.max(0.025, style.unit * 2.25));

    const raised =
      style.selected !== null &&
      (edge.from === style.selected || edge.to === style.selected);

    const parts =
      located.lane === null
        ? [
            directedEnds(
              from.x,
              from.y,
              to.x,
              to.y,
              fromHalf,
              toHalf,
              located.shift,
              arrow,
            ),
          ]
        : routeRow(
            {
              fromX: from.x,
              fromY: from.y,
              toX: to.x,
              toY: to.y,
              fromHalf,
              toHalf,
            },
            located.lane,
            Math.min(1.35, Math.max(arrow + style.unit * 4, 0.7)),
            Math.min(0.8, Math.max(style.unit * 10, 0.42)),
          ).map((part) => trace(part, arrow));

    let head: Segment | null = null;

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];

      if (part !== null && part.head > 0) head = part;

      const length =
        part === null ? 0 : Math.hypot(part.x2 - part.x1, part.y2 - part.y1);

      this.matrix(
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

    this.matrix(
      this.heads,
      located.head,
      {
        x: head === null ? 0 : (head.x2 + head.tipX) / 2,
        y: head === null ? 0 : (head.y2 + head.tipY) / 2,
        angle: head?.angle ?? 0,
        w: head?.head ?? 0,
        h: head?.head ?? 0,
        z: raised ? RAISED_ARROW_Z : REST_ARROW_Z,
      },
      all,
    );
  }

  private matrix(
    mesh: EdgeMesh | null,
    index: number,
    box: {
      x: number;
      y: number;
      angle: number;
      w: number;
      h: number;
      z: number;
    },
    all: boolean,
  ): void {
    if (mesh === null) return;

    const array = mesh.instanceMatrix.array;
    const offset = index * 16;
    const cos = Math.cos(box.angle);
    const sin = Math.sin(box.angle);
    array[offset] = cos * box.w;
    array[offset + 1] = sin * box.w;
    array[offset + 4] = -sin * box.h;
    array[offset + 5] = cos * box.h;
    array[offset + 12] = box.x;
    array[offset + 13] = box.y;
    array[offset + 14] = box.z;

    if (!all) mesh.instanceMatrix.addUpdateRange(offset, 16);
  }
}
