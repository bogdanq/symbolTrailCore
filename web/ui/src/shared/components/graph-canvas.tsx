import { Button } from "@base-ui/react/button";
import { useLayoutEffect, useRef } from "react";
import {
  Color,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Intersection, Material } from "three";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import type { FlowNodeType, FlowRole } from "./flow-node";
import { flowNode } from "./flow-node";
import {
  heatRgb,
  layoutFolders,
  layoutGraph,
  layoutHeat,
  maxCommits,
} from "./graph-layout";
import type { LayoutFrame, LayoutPoint } from "./graph-layout";
import { GraphEdges, type GraphEdgeStyle } from "./graph-edges";

export type CanvasNode = {
  id: string;
  label: string;
  type: FlowNodeType;
  depth?: number;
  file?: string;
};

export type CanvasEdge = {
  from: string;
  to: string;
  cycle?: boolean;
};

export type HeatPoint = {
  id: string;
  label: string;
  lines: number | null;
  shas: number;
  size: number | null;
};

export type GraphHome = {
  id: string;
  kind: "node" | "folder";
};

export type GraphCanvasProps = {
  className?: string;
  layout: "graph" | "folders" | "heat";
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  heat?: HeatPoint[];
  home?: GraphHome;
  selected: string | null;
  onSelect: (id: string) => void;
};

type HomeBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type SceneData = {
  layout: GraphCanvasProps["layout"];
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  heat: readonly HeatPoint[];
};

type NodePaint = { color: Color; scale: number };

const GESTURE_MS = 150;
const CLICK_PX = 3;
const FRUSTUM = 18;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.12;
const NODE_ORDER = 1;
const FRAME_ORDER = 2;
const REST_NODE_Z = 0;
const RAISED_NODE_Z = 0.4;
const NODE_BOUND_PADDING = 2;
const FOLDER_FRAME_Z = 0.85;
const FILE_FRAME_Z = 0.95;
const FRAME_STROKE_PX = 4;
const FRAME_STROKE_MIN = 0.05;
const FRAME_STROKE_SHARE = 0.06;
const LABEL_PX = 18;
const LABEL_GAP = 4;
const GRID_PX = 50;
const GRID_LINE_PX = 0.5;
const GRID_Z = -1;

const GRID_VERT = `
  varying vec2 vPos;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const GRID_FRAG = `
  varying vec2 vPos;
  uniform float uGap;
  uniform float uThickness;
  uniform vec3 uColor;
  void main() {
    vec2 cell = fract(vPos / uGap);
    vec2 along = min(cell, 1.0 - cell) * uGap;
    float dist = min(along.x, along.y);
    if (dist > uThickness) discard;
    gl_FragColor = vec4(uColor, 1.0);
  }
`;

const LABEL_CLASS =
  "pointer-events-none absolute left-0 top-0 whitespace-nowrap text-[13px]";

function srgb(red: number, green: number, blue: number): Color {
  return new Color().setRGB(
    red / 255,
    green / 255,
    blue / 255,
    SRGBColorSpace,
  );
}

function pathInFolder(path: string, folder: string): boolean {
  if (folder === "") {
    return true;
  }

  if (path === folder) {
    return true;
  }

  return path.startsWith(`${folder}/`);
}

const EMPTY: SceneData = {
  layout: "graph",
  nodes: [],
  edges: [],
  heat: [],
};

function byName(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

function* inRange<T extends { x: number }>(
  sorted: readonly T[],
  min: number,
  max: number,
): Generator<T> {
  let left = 0;
  let right = sorted.length;

  while (left < right) {
    const middle = Math.floor((left + right) / 2);

    if (sorted[middle].x < min) left = middle + 1;

    else right = middle;
  }

  for (let index = left; index < sorted.length; index += 1) {
    const point = sorted[index];

    if (point.x > max) break;

    yield point;
  }
}

function idSignature(data: SceneData): string {
  const ids =
    data.layout === "heat"
      ? data.heat.map((point) => point.id)
      : data.nodes.map((node) => `${node.id}\0${node.file ?? ""}`);

  return `${data.layout}\0${[...new Set(ids)].sort(byName).join("\0")}`;
}

function edgeSignature(edges: readonly CanvasEdge[]): string {
  return edges
    .map((edge) => `${edge.from}\0${edge.to}\0${edge.cycle ? "1" : "0"}`)
    .sort(byName)
    .join("\n");
}

function heatSignature(points: readonly HeatPoint[]): string {
  return points
    .map((point) => {
      const lines = point.lines === null ? "" : String(point.lines);
      const size = point.size === null ? "" : String(point.size);

      return `${point.id}\0${point.shas}\0${lines}\0${size}`;
    })
    .sort(byName)
    .join("\n");
}

function spanSignature(points: readonly HeatPoint[]): string {
  return points
    .map((point) => {
      const lines = point.lines === null ? "" : String(point.lines);
      const size = point.size === null ? "" : String(point.size);

      return `${point.id}\0${lines}\0${size}`;
    })
    .sort(byName)
    .join("\n");
}

function disposeMaterial(material: Material | Material[]): void {
  if (Array.isArray(material)) {
    for (const item of material) {
      item.dispose();
    }

    return;
  }

  material.dispose();
}

function isInstanceHit(
  hit: Intersection,
): hit is Intersection & { instanceId: number } {
  return typeof hit.instanceId === "number";
}

function isButtonTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button") !== null;
}

class CanvasEngine {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: OrthographicCamera;
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly vector = new Vector3();
  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private readonly observer: ResizeObserver;
  private data: SceneData = EMPTY;
  private catalog = new Map<string, CanvasNode>();
  private heat = new Map<string, HeatPoint>();
  private readonly paints = new Map<string, NodePaint>();
  private placed: LayoutPoint[] = [];
  private frames: LayoutFrame[] = [];
  private labelPoints: LayoutPoint[] = [];
  private labelFrames: { x: number; y: number; frame: LayoutFrame }[] = [];
  private frameLines: InstancedMesh | null = null;
  private readonly grid: Mesh;
  private mesh: InstancedMesh | null = null;
  private readonly lines = new GraphEdges(this.scene);
  private pointIndex = new Map<string, number>();
  private meshCapacity = 0;
  private incoming = new Set<string>();
  private outgoing = new Set<string>();

  private readonly edgeGray = srgb(
    156,
    163,
    175,
  );

  private readonly edgeHot = srgb(
    194,
    65,
    12,
  );

  private readonly edgeIn = srgb(
    180,
    83,
    9,
  );

  private readonly edgeOut = srgb(
    15,
    118,
    110,
  );

  private readonly edgeBoth = srgb(
    109,
    40,
    217,
  );

  private readonly edgeDim = srgb(
    229,
    231,
    235,
  );

  private maxShas = 0;
  private selected: string | null = null;
  private home: GraphHome | null = null;
  private idSig = "";
  private edgeSig = "";
  private heatSig = "";
  private spanSig = "";
  private frame = 0;
  private zoomTimer = 0;
  private resizeTimer = 0;
  private dead = false;
  private needsRender = true;
  private dragging = false;
  private moved = false;
  private pendingX = 0;
  private pendingY = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly labels: HTMLElement,
    private readonly onSelect: (id: string) => void,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setClearColor(0xf9fafb, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = "absolute inset-0 h-full w-full";
    this.root.insertBefore(this.renderer.domElement, this.root.firstChild);

    this.renderer.domElement.addEventListener(
      "webglcontextrestored",
      this.onContextRestored,
    );

    this.camera = new OrthographicCamera(
      -FRUSTUM,
      FRUSTUM,
      FRUSTUM,
      -FRUSTUM,
      0.1,
      100,
    );

    this.camera.position.z = 10;
    this.grid = this.createGrid();
    this.scene.add(this.grid);

    this.observer = new ResizeObserver(() => {
      this.scheduleResize();
    });

    this.observer.observe(this.root);
    this.root.addEventListener("pointerdown", this.onPointerDown);

    this.root.addEventListener(
      "wheel",
      this.onWheel,
      { passive: false },
    );

    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointermove", this.onDragMove);
    this.applySize();
    this.frame = requestAnimationFrame(this.loop);
  }

  setSelected(id: string | null): void {
    if (this.selected === id) {
      return;
    }

    const dimChanged = (this.selected === null) !== (id === null);
    const changed = new Set([...this.incoming, ...this.outgoing]);

    if (this.selected !== null) changed.add(this.selected);

    this.selected = id;
    this.indexNeighborhood();

    if (id !== null) changed.add(id);

    for (const neighbor of this.incoming) changed.add(neighbor);

    for (const neighbor of this.outgoing) changed.add(neighbor);

    this.recolor(dimChanged ? undefined : changed);
    this.paintScale(changed);
    this.lines.refresh(this.edgeStyle(), changed);
  }

  setData(data: SceneData): void {
    const same =
      data.layout === this.data.layout &&
      (data.layout === "heat"
        ? data.heat === this.data.heat
        : data.nodes === this.data.nodes && data.edges === this.data.edges);

    if (same) return;

    this.needsRender = true;
    const nextIds = idSignature(data);
    const nextEdges = edgeSignature(data.edges);
    const nextHeat = heatSignature(data.heat);
    const nextSpan = spanSignature(data.heat);
    const idsChanged = nextIds !== this.idSig;
    this.data = data;
    this.indexData();
    this.indexNeighborhood();

    if (idsChanged) {
      this.idSig = nextIds;
      this.edgeSig = nextEdges;
      this.heatSig = nextHeat;
      this.spanSig = nextSpan;
      this.writeLayout(true);

      return;
    }

    if (data.layout === "heat" && nextSpan !== this.spanSig) {
      this.edgeSig = nextEdges;
      this.heatSig = nextHeat;
      this.spanSig = nextSpan;
      this.writeLayout(false);

      return;
    }

    if (nextEdges !== this.edgeSig) {
      this.edgeSig = nextEdges;
      this.indexNeighborhood();
      this.recolor();
      this.paintScale();
      this.writeLines();
    }

    if (nextHeat !== this.heatSig) {
      this.heatSig = nextHeat;
      this.recolor();
    }
  }

  zoomBy(factor: number): void {
    if (this.dead) {
      return;
    }

    const next = this.camera.zoom * factor;
    this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
    this.scheduleLayout();
  }

  showHome(home: GraphHome): void {
    if (this.dead) {
      return;
    }

    this.home = home;
    const box = this.homeMark();
    this.writeFrames();

    if (home.kind === "node") {
      const point = this.placed.find((item) => item.id === home.id);

      if (point === undefined) {
        return;
      }

      this.lookAt(point.x, point.y);
      this.onSelect(home.id);

      return;
    }

    if (box === null) {
      return;
    }

    this.lookAt(box.x, box.y);
  }

  dispose(): void {
    if (this.dead) {
      return;
    }

    this.dead = true;
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.zoomTimer);
    window.clearTimeout(this.resizeTimer);
    this.observer.disconnect();
    this.root.removeEventListener("pointerdown", this.onPointerDown);
    this.root.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointermove", this.onDragMove);
    this.destroyMesh();
    this.lines.dispose();
    this.destroyFrames();
    this.destroyGrid();
    this.labels.replaceChildren();

    this.renderer.domElement.removeEventListener(
      "webglcontextrestored",
      this.onContextRestored,
    );

    this.renderer.dispose();
    this.renderer.domElement.remove();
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

  private place(): LayoutPoint[] {
    if (this.data.layout === "heat") {
      this.frames = [];

      return layoutHeat(this.data.heat);
    }

    const laid =
      this.data.layout === "folders"
        ? layoutFolders(this.data.nodes)
        : layoutGraph(this.data.nodes, this.data.edges);

    this.frames = laid.frames;

    return laid.points;
  }

  private writeLayout(resetView: boolean): void {
    this.placed = this.place();

    this.pointIndex = new Map(
      this.placed.map((point, index) => [point.id, index]),
    );

    this.labelPoints = [...this.placed].sort((a, b) => a.x - b.x);

    this.labelFrames = this.frames
      .map((frame) => ({
        x: frame.x - frame.w / 2,
        y: frame.y + frame.h / 2,
        frame,
      }))
      .sort((a, b) => a.x - b.x);

    this.ensureMesh(this.placed.length);
    this.writeMatrices();
    this.writeLines();
    this.writeFrames();

    if (!resetView) {
      return;
    }

    this.placeCamera();
  }

  private placeCamera(): void {
    this.camera.position.x = 0;
    this.camera.position.y = 0;
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  private lookAt(x: number, y: number): void {
    this.camera.position.x = x;
    this.camera.position.y = y;
    this.needsRender = true;
  }

  private homeMark(): HomeBox | null {
    if (this.home === null || this.home.kind !== "folder") {
      return null;
    }

    return this.folderBox(this.home.id);
  }

  private folderBox(folder: string): HomeBox | null {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let found = false;

    for (const point of this.placed) {
      if (!this.inFolder(point.id, folder)) {
        continue;
      }

      found = true;
      const half = point.span / 2;
      minX = Math.min(minX, point.x - half);
      maxX = Math.max(maxX, point.x + half);
      minY = Math.min(minY, point.y - half);
      maxY = Math.max(maxY, point.y + half);
    }

    if (!found) {
      return null;
    }

    const pad = 0.8;

    return {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2,
    };
  }

  private inFolder(id: string, folder: string): boolean {
    const file = this.catalog.get(id)?.file;

    if (file !== undefined && file !== "") {
      return pathInFolder(file, folder);
    }

    const index = id.indexOf(":");
    const rest = index < 0 ? id : id.slice(index + 1);

    if (rest.startsWith("dir/") || rest.startsWith("door/")) {
      return false;
    }

    return pathInFolder(rest, folder);
  }

  private ensureMesh(count: number): void {
    if (this.mesh !== null && this.meshCapacity === count) {
      this.mesh.count = count;
      this.mesh.renderOrder = NODE_ORDER;

      return;
    }

    this.destroyMesh();

    if (count === 0) {
      return;
    }

    const geometry = new PlaneGeometry(1, 1);
    const material = new MeshBasicMaterial({ color: 0xffffff });

    const mesh = new InstancedMesh(
      geometry,
      material,
      count,
    );

    mesh.count = count;
    mesh.renderOrder = NODE_ORDER;
    this.scene.add(mesh);
    this.mesh = mesh;
    this.meshCapacity = count;
  }

  private writeMatrices(): void {
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    for (let index = 0; index < this.placed.length; index += 1) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      const scale = point.span * this.nodeScale(point.id);

      this.dummy.position.set(
        point.x,
        point.y,
        this.nodeZ(point.id),
      );

      this.dummy.scale.set(
        scale,
        scale,
        1,
      );

      this.dummy.rotation.set(
        0,
        0,
        0,
      );

      this.dummy.updateMatrix();
      mesh.setMatrixAt(index, this.dummy.matrix);
      mesh.setColorAt(index, this.nodeColor(point.id));
    }

    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, this.placed.length * 16);
    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, this.placed.length * 3);
      mesh.instanceColor.needsUpdate = true;
    }

    mesh.count = this.placed.length;
    mesh.computeBoundingSphere();

    if (mesh.boundingSphere) {
      // Запас покрывает увеличение и подъём выбранного узла без нового обхода.
      const span = this.placed.reduce(
        (max, point) => Math.max(max, point.span),
        0,
      );

      mesh.boundingSphere.radius += span * NODE_BOUND_PADDING;
    }
  }

  private recolor(changed?: ReadonlySet<string>): void {
    this.needsRender = true;
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    const indexes =
      changed === undefined
        ? this.placed.keys()
        : [...changed].flatMap((id) => {
            const index = this.pointIndex.get(id);

            return index === undefined ? [] : [index];
          });

    for (const index of indexes) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      mesh.setColorAt(index, this.nodeColor(point.id));

      if (changed !== undefined)
        mesh.instanceColor?.addUpdateRange(index * 3, 3);
    }

    if (mesh.instanceColor) {
      if (changed === undefined) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
      }

      mesh.instanceColor.needsUpdate = true;
    }
  }

  private paintScale(changed?: ReadonlySet<string>): void {
    const mesh = this.mesh;
    const array = mesh?.instanceMatrix.array;

    if (mesh === null || !(array instanceof Float32Array)) {
      return;
    }

    const indexes =
      changed === undefined
        ? this.placed.keys()
        : [...changed].flatMap((id) => {
            const index = this.pointIndex.get(id);

            return index === undefined ? [] : [index];
          });

    for (const index of indexes) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      const scale = point.span * this.nodeScale(point.id);
      const offset = index * 16;
      array[offset] = scale;
      array[offset + 5] = scale;
      array[offset + 10] = 1;
      array[offset + 14] = this.nodeZ(point.id);

      if (changed !== undefined) mesh.instanceMatrix.addUpdateRange(offset, 16);
    }

    if (changed === undefined) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
    }

    mesh.instanceMatrix.needsUpdate = true;
  }

  private nodeZ(id: string): number {
    const role = this.visualRole(id);

    if (role === "idle" || role === "dim") {
      return REST_NODE_Z;
    }

    return RAISED_NODE_Z;
  }

  private nodeScale(id: string): number {
    return this.nodePaint(id).scale;
  }

  private nodeColor(id: string): Color {
    const role = this.visualRole(id);

    if (this.data.layout === "heat" && role !== "selected") {
      const point = this.heat.get(id);

      if (point) {
        const rgb = heatRgb(point, this.maxShas);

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

  private nodePaint(id: string): NodePaint {
    const type = this.catalog.get(id)?.type ?? "file";
    const role = this.visualRole(id);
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

  private visualRole(id: string): FlowRole {
    const role = this.nodeRole(id);

    if (this.data.layout === "heat" && role !== "selected") {
      return "idle";
    }

    return role;
  }

  private nodeRole(id: string): FlowRole {
    if (this.selected === null) {
      return "idle";
    }

    if (id === this.selected) {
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

  private indexNeighborhood(): void {
    this.incoming = new Set();
    this.outgoing = new Set();
    const selected = this.selected;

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

  private edgePaint(edge: CanvasEdge): Color {
    const selected = this.selected;
    const outgoing = selected !== null && edge.from === selected;
    const incoming = selected !== null && edge.to === selected;

    if (outgoing && incoming) {
      return this.edgeBoth;
    }

    if (outgoing) {
      return this.edgeOut;
    }

    if (incoming) {
      return this.edgeIn;
    }

    if (edge.cycle) {
      return this.edgeHot;
    }

    if (selected !== null) {
      return this.edgeDim;
    }

    return this.edgeGray;
  }

  private worldPerPixel(): number {
    const height = Math.max(this.root.clientHeight, 1);
    const worldH = (this.camera.top - this.camera.bottom) / this.camera.zoom;

    return worldH / height;
  }

  private edgeStyle(): GraphEdgeStyle {
    return {
      unit: this.worldPerPixel(),
      selected: this.selected,
      scale: (id) => this.nodeScale(id),
      paint: (edge) => this.edgePaint(edge),
    };
  }

  private writeLines(): void {
    this.needsRender = true;

    this.lines.setData(
      this.data.layout === "heat" ? [] : this.placed,
      this.data.layout === "heat" ? [] : this.data.edges,
    );

    this.lines.refresh(this.edgeStyle());
  }

  private destroyMesh(): void {
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    this.disposeInstance(mesh);
    this.mesh = null;
    this.meshCapacity = 0;
  }

  private destroyFrames(): void {
    if (this.frameLines === null) {
      return;
    }

    this.disposeInstance(this.frameLines);
    this.frameLines = null;
  }

  private paintFrame(
    mesh: InstancedMesh,
    index: number,
    box: { x: number; y: number; w: number; h: number },
    stroke: number,
    z: number,
    ink: Color,
  ): number {
    const left = box.x - box.w / 2;
    const right = box.x + box.w / 2;
    const bottom = box.y - box.h / 2;
    const top = box.y + box.h / 2;

    const sides = [
      { x: box.x, y: top, w: box.w, h: stroke },
      { x: box.x, y: bottom, w: box.w, h: stroke },
      { x: left, y: box.y, w: stroke, h: box.h },
      { x: right, y: box.y, w: stroke, h: box.h },
    ];

    for (const side of sides) {
      this.dummy.position.set(
        side.x,
        side.y,
        z,
      );

      this.dummy.scale.set(
        Math.max(side.w, stroke),
        side.h,
        1,
      );

      this.dummy.rotation.set(
        0,
        0,
        0,
      );

      this.dummy.updateMatrix();
      mesh.setMatrixAt(index, this.dummy.matrix);
      mesh.setColorAt(index, ink);
      index += 1;
    }

    return index;
  }

  private writeFrames(): void {
    this.needsRender = true;
    this.destroyFrames();
    const mark = this.homeMark();
    const count = this.frames.length + (mark === null ? 0 : 1);

    if (count === 0) {
      return;
    }

    const unit = this.worldPerPixel();
    const hairline = Math.max(FRAME_STROKE_MIN, unit * FRAME_STROKE_PX);
    const geometry = new PlaneGeometry(1, 1);
    const material = new MeshBasicMaterial({ color: 0xffffff });

    const mesh = new InstancedMesh(
      geometry,
      material,
      count * 4,
    );

    mesh.count = count * 4;
    mesh.renderOrder = FRAME_ORDER;

    const fileInk = srgb(
      96,
      165,
      250,
    );

    const folderInk = srgb(
      29,
      78,
      216,
    );

    const homeInk = srgb(
      37,
      99,
      235,
    );

    let index = 0;

    for (const frame of this.frames) {
      const z = frame.kind === "folder" ? FOLDER_FRAME_Z : FILE_FRAME_Z;
      const ink = frame.kind === "folder" ? folderInk : fileInk;

      const stroke = Math.min(
        hairline,
        Math.min(frame.w, frame.h) * FRAME_STROKE_SHARE,
      );

      index = this.paintFrame(
        mesh,
        index,
        frame,
        stroke,
        z,
        ink,
      );
    }

    if (mark !== null) {
      index = this.paintFrame(
        mesh,
        index,
        { x: mark.x, y: mark.y, w: mark.w, h: mark.h },
        Math.max(hairline * 2, unit * 3),
        1.6,
        homeInk,
      );
    }

    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }

    this.scene.add(mesh);
    this.frameLines = mesh;
  }

  private disposeInstance(mesh: InstancedMesh): void {
    mesh.removeFromParent();
    mesh.dispose();
    mesh.geometry.dispose();
    mesh.instanceMatrix.dispose();

    if (mesh.instanceColor) {
      mesh.instanceColor.dispose();
    }

    disposeMaterial(mesh.material);
  }

  private scheduleLayout(): void {
    window.clearTimeout(this.zoomTimer);

    this.zoomTimer = window.setTimeout(() => {
      if (this.dead) {
        return;
      }

      this.writeLines();
      this.writeFrames();
    }, GESTURE_MS);
  }

  private scheduleResize(): void {
    window.clearTimeout(this.resizeTimer);

    this.resizeTimer = window.setTimeout(() => {
      if (this.dead) {
        return;
      }

      this.applySize();
    }, GESTURE_MS);
  }

  private applySize(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;

    if (width === 0 || height === 0) {
      return;
    }

    this.renderer.setSize(
      width,
      height,
      false,
    );

    const aspect = width / height;
    this.camera.left = -FRUSTUM * aspect;
    this.camera.right = FRUSTUM * aspect;
    this.camera.top = FRUSTUM;
    this.camera.bottom = -FRUSTUM;
    this.camera.updateProjectionMatrix();
    this.writeLines();
    this.writeFrames();
  }

  private pan(dx: number, dy: number): void {
    const width = Math.max(this.root.clientWidth, 1);
    const height = Math.max(this.root.clientHeight, 1);
    const worldW = (this.camera.right - this.camera.left) / this.camera.zoom;
    const worldH = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    this.camera.position.x -= (dx / width) * worldW;
    this.camera.position.y += (dy / height) * worldH;
    this.needsRender = true;
  }

  private pick(event: PointerEvent): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0 || this.mesh === null) {
      return null;
    }

    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.scene.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.mesh);
    const hit = hits[0];

    if (hit === undefined || !isInstanceHit(hit)) {
      return null;
    }

    return this.placed[hit.instanceId]?.id ?? null;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || isButtonTarget(event.target)) {
      return;
    }

    this.dragging = true;
    this.moved = false;
    this.pendingX = 0;
    this.pendingY = 0;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
  };

  private onDragMove = (event: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }

    const dx = event.clientX - this.lastX;
    const dy = event.clientY - this.lastY;
    this.lastX = event.clientX;
    this.lastY = event.clientY;

    if (!this.moved) {
      this.pendingX += dx;
      this.pendingY += dy;

      if (
        Math.abs(this.pendingX) <= CLICK_PX &&
        Math.abs(this.pendingY) <= CLICK_PX
      ) {
        return;
      }

      this.moved = true;
      this.pan(this.pendingX, this.pendingY);

      return;
    }

    this.pan(dx, dy);
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }

    this.dragging = false;

    if (this.moved) {
      return;
    }

    const id = this.pick(event);

    if (id === null) {
      return;
    }

    this.onSelect(id);
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const factor = event.deltaY > 0 ? 1 / ZOOM_STEP : ZOOM_STEP;
    this.zoomBy(factor);
  };

  private onContextRestored = (): void => {
    this.needsRender = true;
  };

  private loop = (): void => {
    if (this.dead) {
      return;
    }

    this.frame = requestAnimationFrame(this.loop);

    if (!this.needsRender) return;

    this.needsRender = false;
    this.camera.updateMatrixWorld();
    this.syncGrid();
    this.syncLabels();
    this.renderer.render(this.scene, this.camera);
  };

  private createGrid(): Mesh {
    const geometry = new PlaneGeometry(1, 1);

    const material = new ShaderMaterial({
      uniforms: {
        uGap: { value: 1 },
        uThickness: { value: 0.02 },
        uColor: {
          value: new Vector3(
            229 / 255,
            231 / 255,
            235 / 255,
          ),
        },
      },
      vertexShader: GRID_VERT,
      fragmentShader: GRID_FRAG,
      transparent: true,
      depthWrite: false,
    });

    const mesh = new Mesh(geometry, material);
    mesh.position.z = GRID_Z;
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;

    return mesh;
  }

  private syncGrid(): void {
    const height = Math.max(this.root.clientHeight, 1);
    const span = this.camera.top - this.camera.bottom;
    const worldPerPx = span / height;
    const worldW = (this.camera.right - this.camera.left) / this.camera.zoom;
    const worldH = span / this.camera.zoom;
    const screenPx = worldPerPx / this.camera.zoom;
    const material = this.grid.material;

    if (material instanceof ShaderMaterial) {
      material.uniforms.uGap.value = GRID_PX * worldPerPx;
      material.uniforms.uThickness.value = screenPx * GRID_LINE_PX;
    }

    this.grid.position.x = this.camera.position.x;
    this.grid.position.y = this.camera.position.y;

    this.grid.scale.set(
      worldW + GRID_PX * worldPerPx,
      worldH + GRID_PX * worldPerPx,
      1,
    );
  }

  private destroyGrid(): void {
    this.grid.removeFromParent();
    this.grid.geometry.dispose();
    disposeMaterial(this.grid.material);
  }

  private syncLabels(): void {
    const visible: {
      text: string;
      x: number;
      y: number;
      color: string;
      frame: boolean;
      maxWidth: number;
    }[] = [];

    const width = this.root.clientWidth;
    const height = this.root.clientHeight;

    if (width > 0 && height > 0) {
      const worldH = (this.camera.top - this.camera.bottom) / this.camera.zoom;
      const worldW = (this.camera.right - this.camera.left) / this.camera.zoom;
      const left = this.camera.position.x - worldW / 2;
      const right = this.camera.position.x + worldW / 2;
      const bottom = this.camera.position.y - worldH / 2;
      const top = this.camera.position.y + worldH / 2;

      for (const point of inRange(
        this.labelPoints,
        left,
        right,
      )) {
        if (point.y < bottom || point.y > top) continue;

        this.vector.set(
          point.x,
          point.y,
          0,
        );

        this.vector.project(this.camera);

        const inside =
          this.vector.x >= -1 &&
          this.vector.x <= 1 &&
          this.vector.y >= -1 &&
          this.vector.y <= 1 &&
          this.vector.z >= -1 &&
          this.vector.z <= 1;

        if (!inside) {
          continue;
        }

        const radiusPx =
          ((point.span * this.nodeScale(point.id)) / 2 / worldH) * height;

        if (radiusPx * 2 < LABEL_PX) {
          continue;
        }

        const node = this.catalog.get(point.id);
        const role = this.visualRole(point.id);

        const paint = flowNode({
          label: node?.label ?? point.id,
          type: node?.type ?? "file",
          role,
        });

        const label = node?.label ?? point.id;

        const text =
          typeof node?.depth === "number" ? `${label} ${node.depth}` : label;

        const centerY = (-this.vector.y * 0.5 + 0.5) * height;

        visible.push({
          text,
          x: (this.vector.x * 0.5 + 0.5) * width,
          y: centerY - radiusPx - LABEL_GAP,
          color: paint.label,
          frame: false,
          maxWidth: 0,
        });
      }

      for (const anchor of inRange(
        this.labelFrames,
        left - worldW * 0.025,
        right + worldW * 0.025,
      )) {
        const frame = anchor.frame;
        const pixelW = (frame.w / worldH) * height;
        const pixelH = (frame.h / worldH) * height;

        if (pixelW < 72 || pixelH < 22) {
          continue;
        }

        this.vector.set(
          anchor.x,
          anchor.y,
          0,
        );

        this.vector.project(this.camera);

        if (
          this.vector.x < -1.05 ||
          this.vector.x > 1.05 ||
          this.vector.y < -1.05 ||
          this.vector.y > 1.05
        ) {
          continue;
        }

        visible.push({
          text: frame.label,
          x: (this.vector.x * 0.5 + 0.5) * width,
          y: (-this.vector.y * 0.5 + 0.5) * height,
          color: frame.kind === "folder" ? "#1d4ed8" : "#2563eb",
          frame: true,
          maxWidth: Math.max(pixelW - 10, 24),
        });
      }
    }

    while (this.labels.childElementCount < visible.length) {
      const element = document.createElement("div");
      element.className = LABEL_CLASS;
      this.labels.appendChild(element);
    }

    while (this.labels.childElementCount > visible.length) {
      this.labels.lastElementChild?.remove();
    }

    for (let index = 0; index < visible.length; index += 1) {
      const item = visible[index];
      const element = this.labels.children.item(index);

      if (item === undefined || !(element instanceof HTMLElement)) {
        continue;
      }

      if (element.textContent !== item.text) element.textContent = item.text;

      element.style.color = item.color;
      element.style.maxWidth = item.frame ? `${item.maxWidth}px` : "";
      element.style.overflow = item.frame ? "hidden" : "";
      element.style.textOverflow = item.frame ? "ellipsis" : "";
      const shift = `translate(${item.x}px, ${item.y}px)`;

      element.style.transform = item.frame
        ? `${shift} translate(4px, -100%)`
        : `${shift} translate(-50%, -100%)`;
    }
  }
}

export function GraphCanvas({
  className,
  layout,
  nodes,
  edges,
  heat,
  home,
  selected,
  onSelect,
}: GraphCanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<CanvasEngine | null>(null);
  const selectRef = useRef(onSelect);

  selectRef.current = onSelect;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const labels = labelsRef.current;

    if (root === null || labels === null) {
      return;
    }

    const engine = new CanvasEngine(
      root,
      labels,
      (id) => {
        selectRef.current(id);
      },
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    engineRef.current?.setSelected(selected);
  }, [selected]);

  useLayoutEffect(() => {
    engineRef.current?.setData({
      layout,
      nodes,
      edges,
      heat: heat ?? [],
    });
  }, [layout, nodes, edges, heat]);

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative h-[50dvh] w-full shrink-0 touch-none select-none",
        "rounded-lg border border-gray-200 bg-gray-50",
        className,
      )}
    >
      <div
        ref={labelsRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
      {layout !== "heat" && (
        <div
          className={cn(
            "pointer-events-none absolute bottom-2 left-2",
            "flex flex-col gap-0.5 text-[13px] text-gray-600",
          )}
        >
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-amber-700" />
            входящие (кто импортирует)
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-teal-700" />
            исходящие (кого импортирует)
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm bg-violet-700" />в
            обе стороны
          </p>
        </div>
      )}

      {layout === "heat" && (
        <div
          className={cn(
            "pointer-events-none absolute bottom-2 left-2",
            "text-[13px] text-gray-600",
          )}
        >
          <p>размер — строки (байты, если blame пуст)</p>
          <p>цвет — коммиты</p>
        </div>
      )}

      <div className="absolute bottom-2 right-2 flex gap-1">
        {home ? (
          <Button
            type="button"
            aria-label="центрировать"
            className={cn(
              surface.control,
              "inline-flex items-center justify-center px-2 py-1",
            )}
            onClick={() => {
              engineRef.current?.showHome(home);
            }}
          >
            <LocateIcon />
          </Button>
        ) : null}
        <Button
          type="button"
          className={cn(
            surface.control,
            "inline-flex items-center justify-center px-2 py-1",
          )}
          aria-label="ближе"
          onClick={() => engineRef.current?.zoomBy(ZOOM_STEP)}
        >
          +
        </Button>
        <Button
          type="button"
          className={cn(
            surface.control,
            "inline-flex items-center justify-center px-2 py-1",
          )}
          aria-label="дальше"
          onClick={() => engineRef.current?.zoomBy(1 / ZOOM_STEP)}
        >
          −
        </Button>
      </div>
    </div>
  );
}

function LocateIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <circle cx="8" cy="8" r="2.25" />
      <path d="M8 1.5v2.5M8 12v2.5M1.5 8H4M12 8h2.5" strokeLinecap="round" />
    </svg>
  );
}
