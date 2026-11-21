export type LabelBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type GraphLabel = {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  frame: boolean;
  priority: number;
  required: boolean;
};

const CELL = 64;
const CLEARANCE = 3;
const PADDING = 4;
const GAP = 4;

function* cells(box: LabelBox): Generator<string> {
  const left = Math.floor((box.x - CLEARANCE) / CELL);
  const right = Math.floor((box.x + box.w + CLEARANCE) / CELL);
  const top = Math.floor((box.y - CLEARANCE) / CELL);
  const bottom = Math.floor((box.y + box.h + CLEARANCE) / CELL);

  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      yield `${x}:${y}`;
    }
  }
}

function overlaps(box: LabelBox, other: LabelBox): boolean {
  return (
    box.x < other.x + other.w + CLEARANCE &&
    box.x + box.w + CLEARANCE > other.x &&
    box.y < other.y + other.h + CLEARANCE &&
    box.y + box.h + CLEARANCE > other.y
  );
}

function candidates(label: GraphLabel): LabelBox[] {
  const { x, y, w, h, radius } = label;

  if (label.frame) {
    return [{ x: x + GAP, y: y + GAP, w, h }];
  }

  return [
    { x: x - w / 2, y: y - radius - GAP - h, w, h },
    { x: x - w / 2, y: y + radius + GAP, w, h },
    { x: x + radius + GAP, y: y - h / 2, w, h },
    { x: x - radius - GAP - w, y: y - h / 2, w, h },
  ];
}

export function placeLabels(
  labels: readonly GraphLabel[],
  nodes: readonly LabelBox[],
  width: number,
  height: number,
): (LabelBox | null)[] {
  const grid = new Map<string, { box: LabelBox; node: boolean }[]>();

  const placed: (LabelBox | null)[] = labels.map(() => null);

  function occupy(box: LabelBox, node: boolean): void {
    for (const key of cells(box)) {
      const bucket = grid.get(key) ?? [];
      bucket.push({ box, node });
      grid.set(key, bucket);
    }
  }

  function blocked(box: LabelBox, ignoreNodes = false): boolean {
    for (const key of cells(box)) {
      for (const other of grid.get(key) ?? []) {
        if ((!ignoreNodes || !other.node) && overlaps(box, other.box)) {
          return true;
        }
      }
    }

    return false;
  }

  for (const node of nodes) occupy(node, true);

  const ordered = [...labels.entries()].sort(
    ([, left], [, right]) =>
      Number(right.required) - Number(left.required) ||
      left.priority - right.priority,
  );

  for (const [index, label] of ordered) {
    if (
      label.w <= 0 ||
      label.h <= 0 ||
      label.w > width - PADDING * 2 ||
      label.h > height - PADDING * 2
    ) {
      continue;
    }

    const choices = candidates(label).map((box) => ({
      ...box,
      x: Math.max(PADDING, Math.min(box.x, width - PADDING - box.w)),
      y: Math.max(PADDING, Math.min(box.y, height - PADDING - box.h)),
    }));

    const box =
      choices.find((choice) => !blocked(choice)) ??
      (label.required
        ? choices.find((choice) => !blocked(choice, true))
        : undefined);

    if (box === undefined) continue;

    placed[index] = box;
    occupy(box, false);
  }

  return placed;
}
