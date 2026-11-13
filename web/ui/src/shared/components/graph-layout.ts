import type { CanvasEdge, CanvasNode, HeatPoint } from "./graph-canvas";

export type Rgb = [number, number, number];

export type LayoutPoint = {
  id: string;
  x: number;
  y: number;
  span: number;
};

export type LayoutFrame = {
  kind: "file" | "folder";
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type LaidOut = {
  points: LayoutPoint[];
  frames: LayoutFrame[];
};

const NODE_SPAN = 0.72;
const LAYER_X = 2.4;
const LAYER_Y = 1.5;
const GROUP_GAP = 3.2;
const INNER_GAP = 1.6;
const FILE_PAD = 0.9;
const FOLDER_PAD = 0.7;
const FILE_GAP = 1.2;
const FOLDER_GAP = 2.4;
const TREE_DEPTH_X = 1.8;
const TREE_LEAF_STEP = 1.3;
const TREE_SIBLING_GAP = 0.45;
const TREE_PAD = 0.5;
const HEAT_MIN_SPAN = 0.45;
const HEAT_SPAN_SCALE = 3;
const HEAT_ROW_MIN = 4;
const HEAT_ROW_GAP = 0.35;
const HEAT_ITEM_GAP = 0.3;

const NEUTRAL: Rgb = [156 / 255, 163 / 255, 175 / 255];
const AMBER: Rgb = [217 / 255, 119 / 255, 6 / 255];
const WARM: Rgb = [185 / 255, 28 / 255, 28 / 255];

function maxOf(values: readonly number[]): number {
  let max = 0;

  for (const value of values) {
    if (value > max) {
      max = value;
    }
  }

  return max;
}

function byName(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

function dedupe(nodes: readonly CanvasNode[]): CanvasNode[] {
  const seen = new Set<string>();
  const unique: CanvasNode[] = [];

  for (const node of nodes) {
    if (seen.has(node.id)) {
      continue;
    }

    seen.add(node.id);
    unique.push(node);
  }

  return unique;
}

function shiftOf(points: readonly LayoutPoint[]): { x: number; y: number } {
  const first = points[0];

  if (first === undefined) {
    return { x: 0, y: 0 };
  }

  let minX = first.x;
  let maxX = first.x;
  let minY = first.y;
  let maxY = first.y;

  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function center(points: LayoutPoint[]): LayoutPoint[] {
  const shift = shiftOf(points);

  return points.map((point) => ({
    id: point.id,
    x: point.x - shift.x,
    y: point.y - shift.y,
    span: point.span,
  }));
}

function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
}

export function heatRgb(point: HeatPoint, maxShas: number): Rgb {
  if (point.shas === 0 || point.lines === null) {
    return NEUTRAL;
  }

  const scale = maxShas <= 0 ? 0 : Math.min(point.shas / maxShas, 1);

  if (scale < 0.5) {
    return mix(
      NEUTRAL,
      AMBER,
      scale * 2,
    );
  }

  return mix(
    AMBER,
    WARM,
    (scale - 0.5) * 2,
  );
}

export function maxCommits(points: readonly HeatPoint[]): number {
  let max = 0;

  for (const point of points) {
    if (point.lines === null || point.shas === 0) {
      continue;
    }

    max = Math.max(max, point.shas);
  }

  return max;
}

function heatMeasure(point: HeatPoint): number {
  if (point.lines !== null && point.lines > 0) {
    return point.lines;
  }

  if (point.size !== null && point.size > 0) {
    return point.size;
  }

  return 1;
}

export function layoutHeat(points: readonly HeatPoint[]): LayoutPoint[] {
  const unique = new Map<string, HeatPoint>();

  for (const point of points) {
    if (unique.has(point.id)) {
      continue;
    }

    unique.set(point.id, point);
  }

  const sorted = [...unique.values()].sort((left, right) => {
    return byName(left.id, right.id);
  });

  if (sorted.length === 0) {
    return [];
  }

  const measures = sorted.map((point) => heatMeasure(point));

  const maxMeasure = Math.max(1, maxOf(measures));

  const spans = measures.map((measure) =>
    Math.max(
      HEAT_MIN_SPAN,
      (Math.sqrt(measure) / Math.sqrt(maxMeasure)) * HEAT_SPAN_SCALE,
    ),
  );

  const widest = maxOf(spans);

  const total = spans.reduce((sum, span) => sum + span, 0);

  const rowWidth = Math.max(HEAT_ROW_MIN, Math.sqrt(total * widest) * 2);
  const placed: LayoutPoint[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;

  for (let index = 0; index < sorted.length; index += 1) {
    const point = sorted[index];
    const span = spans[index];

    if (point === undefined || span === undefined) {
      continue;
    }

    if (cursorX > 0 && cursorX + span > rowWidth) {
      cursorX = 0;
      cursorY += rowHeight + HEAT_ROW_GAP;
      rowHeight = 0;
    }

    placed.push({
      id: point.id,
      x: cursorX + span / 2,
      y: -(cursorY + span / 2),
      span,
    });

    cursorX += span + HEAT_ITEM_GAP;
    rowHeight = Math.max(rowHeight, span);
  }

  return center(placed);
}

const PARALLEL_GAP = 0.18;

export function parallelShift(index: number, total: number): number {
  if (total < 2) {
    return 0;
  }

  return (index - (total - 1) / 2) * PARALLEL_GAP;
}

export function shiftLine(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  shift: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);

  if (len === 0 || shift === 0) {
    return { x1: fromX, y1: fromY, x2: toX, y2: toY };
  }

  const px = (-dy / len) * shift;
  const py = (dx / len) * shift;

  return {
    x1: fromX + px,
    y1: fromY + py,
    x2: toX + px,
    y2: toY + py,
  };
}

export type DirectedEnds = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tipX: number;
  tipY: number;
  angle: number;
  head: number;
};

const MIN_SPAN = 0.04;

export function directedEnds(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fromHalf: number,
  toHalf: number,
  shift: number,
  arrow: number,
): DirectedEnds | null {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);

  if (len < 1e-6) {
    return null;
  }

  const ux = dx / len;
  const uy = dy / len;
  const axis = Math.max(Math.abs(ux), Math.abs(uy));

  const shifted = shiftLine(
    fromX,
    fromY,
    toX,
    toY,
    shift,
  );

  const startX = shifted.x1 + ux * (fromHalf / axis);
  const startY = shifted.y1 + uy * (fromHalf / axis);
  const tipX = shifted.x2 - ux * (toHalf / axis);
  const tipY = shifted.y2 - uy * (toHalf / axis);
  const span = (tipX - startX) * ux + (tipY - startY) * uy;

  if (span <= MIN_SPAN) {
    return null;
  }

  const head = Math.min(Math.max(arrow, 0), span * 0.45);

  return {
    x1: startX,
    y1: startY,
    x2: tipX - ux * head,
    y2: tipY - uy * head,
    tipX,
    tipY,
    angle: Math.atan2(uy, ux),
    head,
  };
}

const ROW_SLACK = 0.25;
const JOINT = 0.04;
const CROSS_PAD = 0.15;

export type RowEnd = {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromHalf: number;
  toHalf: number;
};

export type LinePart = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  arrow: boolean;
};

type Span = {
  index: number;
  left: number;
  right: number;
  y: number;
  toX: number;
  toY: number;
};

type Bus = {
  indexes: number[];
  left: number;
  right: number;
  y: number;
};

function rowsOf<T extends { y: number }>(
  items: readonly T[],
): Map<number, T[]> {
  const rows = new Map<number, T[]>();

  for (const item of items) {
    const key = Math.floor(item.y / ROW_SLACK);
    const row = rows.get(key) ?? [];
    row.push(item);
    rows.set(key, row);
  }

  return rows;
}

function* nearRows<T>(
  rows: ReadonlyMap<number, T[]>,
  y: number,
): Generator<T[]> {
  const key = Math.floor(y / ROW_SLACK);

  for (let offset = -1; offset <= 1; offset += 1) {
    const row = rows.get(key + offset);

    if (row !== undefined) yield row;
  }
}

function covers(
  left: number,
  right: number,
  otherLeft: number,
  otherRight: number,
): boolean {
  return left < otherRight - CROSS_PAD && right > otherLeft + CROSS_PAD;
}

function meets(
  left: number,
  right: number,
  otherLeft: number,
  otherRight: number,
): boolean {
  return left < otherRight + CROSS_PAD && right > otherLeft - CROSS_PAD;
}

function foreignCenter(
  bus: Bus,
  edges: readonly RowEnd[],
  centerX: number,
): boolean {
  for (const index of bus.indexes) {
    const edge = edges[index];

    if (edge === undefined) {
      continue;
    }

    if (Math.abs(centerX - edge.fromX) <= CROSS_PAD) {
      return false;
    }

    if (Math.abs(centerX - edge.toX) <= CROSS_PAD) {
      return false;
    }
  }

  return true;
}

function crossesCenter(
  bus: Bus,
  edges: readonly RowEnd[],
  centers: ReadonlyMap<number, { x: number; y: number }[]>,
): boolean {
  for (const row of nearRows(centers, bus.y)) {
    let left = 0;
    let right = row.length;

    while (left < right) {
      const middle = Math.floor((left + right) / 2);

      if (row[middle].x <= bus.left + CROSS_PAD) left = middle + 1;

      else right = middle;
    }

    for (let index = left; index < row.length; index += 1) {
      const center = row[index];

      if (center.x >= bus.right - CROSS_PAD) break;

      if (
        sameRow(center.y, bus.y) &&
        foreignCenter(
          bus,
          edges,
          center.x,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

function busesOf(spans: readonly Span[]): Bus[] {
  const groups = new Map<string, Bus>();

  for (const span of spans) {
    const key = `${span.toX.toFixed(3)}\0${span.toY.toFixed(3)}`;
    const bus = groups.get(key);

    if (bus === undefined) {
      groups.set(key, {
        indexes: [span.index],
        left: span.left,
        right: span.right,
        y: span.y,
      });

      continue;
    }

    bus.indexes.push(span.index);
    bus.left = Math.min(bus.left, span.left);
    bus.right = Math.max(bus.right, span.right);
  }

  return [...groups.values()];
}

function sameRow(left: number, right: number): boolean {
  return Math.abs(left - right) <= ROW_SLACK;
}

function overlapsBus(bus: Bus, buses: ReadonlyMap<number, Bus[]>): boolean {
  for (const row of nearRows(buses, bus.y)) {
    for (const other of row) {
      if (other === bus || !sameRow(other.y, bus.y)) {
        continue;
      }

      if (
        covers(
          bus.left,
          bus.right,
          other.left,
          other.right,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

function shouldLift(
  bus: Bus,
  buses: ReadonlyMap<number, Bus[]>,
  edges: readonly RowEnd[],
  centers: ReadonlyMap<number, { x: number; y: number }[]>,
): boolean {
  if (bus.indexes.length >= 2) {
    return true;
  }

  if (
    crossesCenter(
      bus,
      edges,
      centers,
    )
  ) {
    return true;
  }

  return overlapsBus(bus, buses);
}

function byWidth(left: Bus, right: Bus): number {
  const width = left.right - left.left - (right.right - right.left);

  if (width !== 0) {
    return width;
  }

  return left.left - right.left;
}

function laneOf(buses: readonly Bus[]): number[] {
  const order = buses.map((bus, index) => ({ bus, index }));

  order.sort((left, right) => byWidth(left.bus, right.bus));
  const lanes: Map<number, Bus[]>[] = [];

  const assigned = buses.map(() => 0);

  for (const item of order) {
    let lane = 0;

    while (lane < lanes.length) {
      const rows = lanes[lane];
      let busy = false;

      for (const bucket of nearRows(rows, item.bus.y)) {
        busy = bucket.some((other) => {
          return (
            sameRow(other.y, item.bus.y) &&
            meets(
              item.bus.left,
              item.bus.right,
              other.left,
              other.right,
            )
          );
        });

        if (busy) break;
      }

      if (!busy) {
        break;
      }

      lane += 1;
    }

    const rows = lanes[lane] ?? new Map<number, Bus[]>();
    const key = Math.floor(item.bus.y / ROW_SLACK);
    const bucket = rows.get(key) ?? [];
    bucket.push(item.bus);
    rows.set(key, bucket);
    lanes[lane] = rows;
    assigned[item.index] = lane;
  }

  return assigned;
}

function nudge(part: LinePart, atStart: boolean, extra: number): LinePart {
  const dx = part.x2 - part.x1;
  const dy = part.y2 - part.y1;
  const len = Math.hypot(dx, dy);

  if (len < 1e-6 || extra === 0) {
    return part;
  }

  const ux = (dx / len) * extra;
  const uy = (dy / len) * extra;

  if (atStart) {
    return {
      x1: part.x1 - ux,
      y1: part.y1 - uy,
      x2: part.x2,
      y2: part.y2,
      arrow: part.arrow,
    };
  }

  return {
    x1: part.x1,
    y1: part.y1,
    x2: part.x2 + ux,
    y2: part.y2 + uy,
    arrow: part.arrow,
  };
}

export function routeRow(
  edge: RowEnd,
  lane: number,
  drop: number,
  gap: number,
): LinePart[] {
  const x1 = edge.fromX;
  const x2 = edge.toX;
  const fromBottom = edge.fromY - edge.fromHalf;
  const toBottom = edge.toY - edge.toHalf;
  const laneY = Math.min(fromBottom, toBottom) - drop - lane * gap;

  const rise = nudge(
    { x1, y1: fromBottom, x2: x1, y2: laneY, arrow: false },
    false,
    JOINT,
  );

  const run = nudge(
    nudge(
      { x1, y1: laneY, x2, y2: laneY, arrow: false },
      true,
      JOINT,
    ),
    false,
    JOINT,
  );

  const dropPart = nudge(
    { x1: x2, y1: laneY, x2, y2: toBottom, arrow: true },
    true,
    JOINT,
  );

  return [rise, run, dropPart];
}

export function routeRows(
  edges: readonly RowEnd[],
  centers: readonly { x: number; y: number }[],
  drop: number,
  gap: number,
): (LinePart[] | null)[] {
  return rowLanes(edges, centers).map((lane, index) =>
    lane === null
      ? null
      : routeRow(
          edges[index],
          lane,
          drop,
          gap,
        ),
  );
}

export function rowLanes(
  edges: readonly RowEnd[],
  centers: readonly { x: number; y: number }[],
): (number | null)[] {
  const routed: (number | null)[] = [];

  for (let index = 0; index < edges.length; index += 1) {
    routed.push(null);
  }

  const spans: Span[] = [];

  for (let index = 0; index < edges.length; index += 1) {
    const edge = edges[index];

    if (edge === undefined) {
      continue;
    }

    if (Math.abs(edge.fromY - edge.toY) > ROW_SLACK) {
      continue;
    }

    const span = Math.abs(edge.toX - edge.fromX);

    if (span < 1e-4) {
      continue;
    }

    spans.push({
      index,
      left: Math.min(edge.fromX, edge.toX),
      right: Math.max(edge.fromX, edge.toX),
      y: (edge.fromY + edge.toY) / 2,
      toX: edge.toX,
      toY: edge.toY,
    });
  }

  const buses = busesOf(spans);

  if (buses.length === 0) return routed;

  const busRows = rowsOf(buses);
  const centerRows = rowsOf(centers);

  for (const row of centerRows.values()) row.sort((a, b) => a.x - b.x);

  const lifted = buses.filter((bus) =>
    shouldLift(
      bus,
      busRows,
      edges,
      centerRows,
    ),
  );

  if (lifted.length === 0) {
    return routed;
  }

  const lanes = laneOf(lifted);

  for (let busIndex = 0; busIndex < lifted.length; busIndex += 1) {
    const bus = lifted[busIndex];
    const lane = lanes[busIndex] ?? 0;

    if (bus === undefined) {
      continue;
    }

    for (const index of bus.indexes) {
      const edge = edges[index];

      if (edge === undefined) {
        continue;
      }

      routed[index] = lane;
    }
  }

  return routed;
}

function linksOf(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): Map<string, string[]> {
  const ids = new Set<string>();

  for (const node of nodes) {
    ids.add(node.id);
  }

  const adjacent = new Map<string, string[]>();

  for (const id of ids) {
    adjacent.set(id, []);
  }

  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      continue;
    }

    adjacent.get(edge.from)?.push(edge.to);
    adjacent.get(edge.to)?.push(edge.from);
  }

  return adjacent;
}

function fileLinks(
  members: readonly CanvasNode[],
  adjacent: ReadonlyMap<string, readonly string[]>,
): Map<string, string[]> {
  const ids = new Set<string>();

  for (const member of members) {
    ids.add(member.id);
  }

  const local = new Map<string, string[]>();

  for (const id of ids) {
    const nexts: string[] = [];

    for (const next of adjacent.get(id) ?? []) {
      if (!ids.has(next)) {
        continue;
      }

      nexts.push(next);
    }

    local.set(id, nexts);
  }

  return local;
}

function placeFlow(
  nodes: readonly CanvasNode[],
  adjacent: ReadonlyMap<string, readonly string[]>,
  gap: number,
): LayoutPoint[] {
  const unique = dedupe(nodes);
  const neighbors = new Map<string, string[]>();

  for (const node of unique) {
    const list = adjacent.get(node.id);
    neighbors.set(node.id, list === undefined ? [] : [...list].sort(byName));
  }

  const seen = new Set<string>();
  const components: string[][] = [];
  const sortedIds = unique.map((node) => node.id).sort(byName);

  for (const id of sortedIds) {
    if (seen.has(id)) {
      continue;
    }

    const component: string[] = [];
    const queue = [id];
    seen.add(id);
    let head = 0;

    while (head < queue.length) {
      const current = queue[head];
      head += 1;

      if (current === undefined) {
        continue;
      }

      component.push(current);

      for (const next of neighbors.get(current) ?? []) {
        if (seen.has(next)) {
          continue;
        }

        seen.add(next);
        queue.push(next);
      }
    }

    components.push(component);
  }

  const placed: LayoutPoint[] = [];
  let offsetX = 0;

  for (const component of components) {
    const root = [...component].sort(byName)[0];

    if (root === undefined) {
      continue;
    }

    const layerOf = new Map<string, number>();
    const layerQueue = [root];
    layerOf.set(root, 0);
    let layerHead = 0;

    while (layerHead < layerQueue.length) {
      const current = layerQueue[layerHead];
      layerHead += 1;

      if (current === undefined) {
        continue;
      }

      const depth = layerOf.get(current) ?? 0;

      for (const next of neighbors.get(current) ?? []) {
        if (layerOf.has(next)) {
          continue;
        }

        layerOf.set(next, depth + 1);
        layerQueue.push(next);
      }
    }

    const layers = new Map<number, string[]>();

    for (const id of component) {
      const depth = layerOf.get(id) ?? 0;
      const list = layers.get(depth) ?? [];
      list.push(id);
      layers.set(depth, list);
    }

    const depths = [...layers.keys()].sort((left, right) => left - right);

    let width = 0;

    for (const depth of depths) {
      const list = layers.get(depth) ?? [];
      list.sort(byName);
      width = depth * LAYER_X;
      const offsetY = ((list.length - 1) * LAYER_Y) / 2;

      for (let index = 0; index < list.length; index += 1) {
        const id = list[index];

        if (id === undefined) {
          continue;
        }

        placed.push({
          id,
          x: offsetX + depth * LAYER_X,
          y: offsetY - index * LAYER_Y,
          span: NODE_SPAN,
        });
      }
    }

    offsetX += width + gap;
  }

  return placed;
}

function repoOf(id: string): string {
  const index = id.indexOf(":");

  if (index <= 0) {
    return "";
  }

  return id.slice(0, index);
}

function parentFolder(file: string): string {
  const index = file.lastIndexOf("/");

  if (index <= 0) {
    return "";
  }

  return file.slice(0, index);
}

function baseName(file: string): string {
  const index = file.lastIndexOf("/");

  if (index < 0 || index === file.length - 1) {
    return file;
  }

  return file.slice(index + 1);
}

function folderLabel(repo: string, folder: string): string {
  if (folder === "") {
    if (repo !== "") {
      return repo;
    }

    return ".";
  }

  const parts = folder.split("/");

  if (parts.length <= 2) {
    return folder;
  }

  return parts.slice(-2).join("/");
}

type Bounds = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

function boundsOf(points: readonly LayoutPoint[]): Bounds | null {
  const first = points[0];

  if (first === undefined) {
    return null;
  }

  let minX = first.x - first.span / 2;
  let maxX = first.x + first.span / 2;
  let minY = first.y - first.span / 2;
  let maxY = first.y + first.span / 2;

  for (const point of points) {
    const half = point.span / 2;
    minX = Math.min(minX, point.x - half);
    maxX = Math.max(maxX, point.x + half);
    minY = Math.min(minY, point.y - half);
    maxY = Math.max(maxY, point.y + half);
  }

  return { minX, maxX, minY, maxY };
}

function movePoints(
  points: readonly LayoutPoint[],
  dx: number,
  dy: number,
): LayoutPoint[] {
  const moved: LayoutPoint[] = [];

  for (const point of points) {
    moved.push({
      id: point.id,
      x: point.x + dx,
      y: point.y + dy,
      span: point.span,
    });
  }

  return moved;
}

function recenter(points: LayoutPoint[], frames: LayoutFrame[]): LaidOut {
  const shift = shiftOf(points);

  return {
    points: points.map((point) => ({
      id: point.id,
      x: point.x - shift.x,
      y: point.y - shift.y,
      span: point.span,
    })),
    frames: frames.map((frame) => ({
      kind: frame.kind,
      label: frame.label,
      x: frame.x - shift.x,
      y: frame.y - shift.y,
      w: frame.w,
      h: frame.h,
    })),
  };
}

function packByFolder(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): LaidOut {
  const folders = new Map<string, Map<string, CanvasNode[]>>();

  for (const node of nodes) {
    const file = node.file;

    if (file === undefined || file === "") {
      continue;
    }

    const folderKey = `${repoOf(node.id)}\0${parentFolder(file)}`;
    const files = folders.get(folderKey) ?? new Map<string, CanvasNode[]>();
    const list = files.get(file) ?? [];
    list.push(node);
    files.set(file, list);
    folders.set(folderKey, files);
  }

  const adjacent = linksOf(nodes, edges);
  const points: LayoutPoint[] = [];
  const frames: LayoutFrame[] = [];
  let originX = 0;

  for (const folderKey of [...folders.keys()].sort(byName)) {
    const files = folders.get(folderKey);

    if (files === undefined) {
      continue;
    }

    const slash = folderKey.indexOf("\0");
    const repo = slash < 0 ? "" : folderKey.slice(0, slash);
    const folder = slash < 0 ? folderKey : folderKey.slice(slash + 1);
    let cursor = originX;
    let maxHalf = 0;
    let fileCount = 0;

    for (const file of [...files.keys()].sort(byName)) {
      const members = files.get(file) ?? [];

      const local = placeFlow(
        members,
        fileLinks(members, adjacent),
        INNER_GAP,
      );

      const box = boundsOf(local);

      if (box === null) {
        continue;
      }

      const width = box.maxX - box.minX + FILE_PAD * 2;
      const height = box.maxY - box.minY + FILE_PAD * 2;
      const dx = cursor + FILE_PAD - box.minX;
      const dy = -((box.minY + box.maxY) / 2);

      points.push(
        ...movePoints(
          local,
          dx,
          dy,
        ),
      );

      if (members.length >= 2) {
        frames.push({
          kind: "file",
          label: baseName(file),
          x: cursor + width / 2,
          y: 0,
          w: width,
          h: height,
        });
      }

      cursor += width + FILE_GAP;
      maxHalf = Math.max(maxHalf, height / 2);
      fileCount += 1;
    }

    if (fileCount === 0) {
      continue;
    }

    if (fileCount < 2) {
      originX = cursor - FILE_GAP + FOLDER_GAP;

      continue;
    }

    const contentRight = cursor - FILE_GAP;

    frames.push({
      kind: "folder",
      label: folderLabel(repo, folder),
      x: (originX + contentRight) / 2,
      y: 0,
      w: contentRight - originX + FOLDER_PAD * 2,
      h: maxHalf * 2 + FOLDER_PAD * 2,
    });

    originX = contentRight + FOLDER_PAD * 2 + FOLDER_GAP;
  }

  return { points, frames };
}

function joinLoose(packed: LaidOut, loose: readonly LayoutPoint[]): LaidOut {
  const looseBox = boundsOf(loose);

  if (looseBox === null) {
    return packed;
  }

  const packedBox = boundsOf(packed.points);
  const left = packedBox === null ? 0 : packedBox.maxX + FOLDER_GAP;
  const dx = left - looseBox.minX;
  const dy = -((looseBox.minY + looseBox.maxY) / 2);

  return {
    points: [
      ...packed.points,
      ...movePoints(
        loose,
        dx,
        dy,
      ),
    ],
    frames: packed.frames,
  };
}

export function layoutGraph(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): LaidOut {
  const unique = dedupe(nodes);
  const grouped: CanvasNode[] = [];
  const loose: CanvasNode[] = [];

  for (const node of unique) {
    if (node.file) {
      grouped.push(node);
    }

    else {
      loose.push(node);
    }
  }

  if (grouped.length === 0) {
    return {
      points: center(
        placeFlow(
          unique,
          linksOf(unique, edges),
          GROUP_GAP,
        ),
      ),
      frames: [],
    };
  }

  const packed = packByFolder(grouped, edges);

  const joined = joinLoose(
    packed,
    placeFlow(
      loose,
      linksOf(loose, edges),
      GROUP_GAP,
    ),
  );

  return recenter(joined.points, joined.frames);
}

type Folder = {
  name: string;
  leafId: string | null;
  children: Folder[];
  byName: Map<string, Folder>;
};

function childFolder(parent: Folder, name: string): Folder {
  const found = parent.byName.get(name);

  if (found) {
    return found;
  }

  const created: Folder = {
    name,
    leafId: null,
    children: [],
    byName: new Map(),
  };

  parent.children.push(created);
  parent.byName.set(name, created);

  return created;
}

type FolderExtent = {
  nextY: number;
  leaves: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

function freshExtent(nextY: number): FolderExtent {
  return {
    nextY,
    leaves: 0,
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
}

function coverPoint(
  extent: FolderExtent,
  x: number,
  y: number,
  span: number,
): void {
  const half = span / 2;
  extent.minX = Math.min(extent.minX, x - half);
  extent.maxX = Math.max(extent.maxX, x + half);
  extent.minY = Math.min(extent.minY, y - half);
  extent.maxY = Math.max(extent.maxY, y + half);
}

function absorbExtent(target: FolderExtent, child: FolderExtent): void {
  if (child.leaves === 0) {
    return;
  }

  target.leaves += child.leaves;
  target.minX = Math.min(target.minX, child.minX);
  target.maxX = Math.max(target.maxX, child.maxX);
  target.minY = Math.min(target.minY, child.minY);
  target.maxY = Math.max(target.maxY, child.maxY);
}

function folderTitle(name: string): string {
  const index = name.lastIndexOf(":");

  if (index >= 0 && index < name.length - 1) {
    return name.slice(index + 1);
  }

  return name;
}

/** `repo:a/b.js` → `repo`, `a`, `b.js`. Имя снимка — первый сегмент, не `repo:a`. */
function treeParts(id: string): string[] {
  const repo = repoOf(id);
  const rest = repo === "" ? id : id.slice(repo.length + 1);

  const fileParts = rest.split("/").filter((part) => part.length > 0);

  if (repo !== "") {
    return [repo, ...fileParts];
  }

  return fileParts.length > 0 ? fileParts : [id];
}

export function layoutFolders(nodes: readonly CanvasNode[]): LaidOut {
  const root: Folder = {
    name: "",
    leafId: null,
    children: [],
    byName: new Map(),
  };

  for (const node of dedupe(nodes)) {
    const usable = treeParts(node.id);
    let cursor = root;

    for (let index = 0; index < usable.length; index += 1) {
      const name = usable[index] ?? node.id;
      cursor = childFolder(cursor, name);

      if (index === usable.length - 1) {
        cursor.leafId = node.id;
      }
    }
  }

  const placed: LayoutPoint[] = [];
  const frames: LayoutFrame[] = [];

  function walk(folder: Folder, depth: number, y: number): FolderExtent {
    const extent = freshExtent(y);

    if (folder.leafId !== null) {
      const x = depth * TREE_DEPTH_X;
      const pointY = -extent.nextY;

      placed.push({
        id: folder.leafId,
        x,
        y: pointY,
        span: NODE_SPAN,
      });

      coverPoint(
        extent,
        x,
        pointY,
        NODE_SPAN,
      );

      extent.leaves += 1;
      extent.nextY += TREE_LEAF_STEP;
    }

    const children = [...folder.children].sort((left, right) =>
      byName(left.name, right.name),
    );

    for (const child of children) {
      const nested = walk(
        child,
        depth + 1,
        extent.nextY,
      );

      absorbExtent(extent, nested);
      extent.nextY = nested.nextY + TREE_SIBLING_GAP;
    }

    if (folder.name !== "" && (extent.leaves >= 2 || depth === 1)) {
      frames.push({
        kind: "folder",
        label: folderTitle(folder.name),
        x: (extent.minX + extent.maxX) / 2,
        y: (extent.minY + extent.maxY) / 2,
        w: extent.maxX - extent.minX + TREE_PAD * 2,
        h: extent.maxY - extent.minY + TREE_PAD * 2,
      });
    }

    return extent;
  }

  walk(
    root,
    0,
    0,
  );

  return recenter(placed, frames);
}
