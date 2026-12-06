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
  frame?: true;
  priority: number;
  required: boolean;
  edgePoints?: readonly { x: number; y: number }[];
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

function candidates(label: GraphLabel, extraGap = 0): LabelBox[] {
  const { x, y, w, h, radius } = label;

  if (label.frame !== undefined) {
    return [{ x: x + GAP, y: y + GAP, w, h }];
  }

  const points = label.edgePoints ?? [label];
  const gap = GAP + extraGap;
  const gaps = label.edgePoints ? [gap, gap + h + CLEARANCE] : [gap];

  return gaps.flatMap((gap) =>
    points.flatMap(({ x, y }) => [
      { x: x - w / 2, y: y - radius - gap - h, w, h },
      { x: x - w / 2, y: y + radius + gap, w, h },
      { x: x + radius + gap, y: y - h / 2, w, h },
      { x: x - radius - gap - w, y: y - h / 2, w, h },
    ]),
  );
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

  function insideView(box: LabelBox): LabelBox {
    return {
      ...box,
      x: Math.max(PADDING, Math.min(box.x, width - PADDING - box.w)),
      y: Math.max(PADDING, Math.min(box.y, height - PADDING - box.h)),
    };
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

    const positions = candidates(label);

    const choices =
      label.frame !== undefined
        ? positions.filter((position) => {
            const fitted = insideView(position);

            return fitted.x === position.x && fitted.y === position.y;
          })
        : positions.map(insideView);

    let box = choices.find((choice) => !blocked(choice));

    if (box === undefined && label.frame !== undefined) {
      box = choices.find((choice) => !blocked(choice, true));
    }

    if (box === undefined && label.required) {
      box =
        choices.find((choice) => !blocked(choice, true)) ??
        candidates(label, (label.h + CLEARANCE) * 2)
          .map(insideView)
          .find((choice) => !blocked(choice, true)) ??
        choices[0];
    }

    if (box === undefined) continue;

    placed[index] = box;
    occupy(box, false);
  }

  return placed;
}
