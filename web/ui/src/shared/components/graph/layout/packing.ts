import { byName } from "../order";
import type { Group, GroupBlock } from "./hierarchy";

const TREE_LEAF_WIDTH = 3.2;
const TREE_LEAF_HEIGHT = 2.4;
const TREE_SIBLING_GAP = 0.6;
const TREE_PAD = 0.6;
const TREE_HEADER = 0.8;
const TREE_ASPECT = 1.8;
const HEAT_ROW_GAP = 0.35;
const HEAT_ITEM_GAP = 0.3;

export const FRAME_GAP = Math.min(TREE_PAD, TREE_SIBLING_GAP);

function groupContent(group: Group, heat: boolean) {
  const children = [...group.children.entries()]
    .sort(([left], [right]) => byName(left, right))
    .map(([, child]) => packGroup(child, heat));

  const points = [...group.points].sort(
    (left, right) =>
      (left.depth ?? Infinity) - (right.depth ?? Infinity) ||
      byName(left.id, right.id),
  );

  const content = [
    ...children.map((child) => ({ content: child, w: child.w, h: child.h })),
    ...points.map((point) => ({
      content: point,
      w: heat ? point.span + HEAT_ITEM_GAP : TREE_LEAF_WIDTH,
      h: heat ? point.span + HEAT_ROW_GAP : TREE_LEAF_HEIGHT,
    })),
  ];

  return content;
}

export function packGroup(group: Group, heat: boolean): GroupBlock {
  const content = groupContent(group, heat);
  const pad = group.kind === null ? 0 : TREE_PAD;
  const header = group.kind === null ? 0 : TREE_HEADER;
  let area = 0;
  let widest = 0;

  for (const item of content) {
    area += (item.w + TREE_SIBLING_GAP) * (item.h + TREE_SIBLING_GAP);
    widest = Math.max(widest, item.w);
  }

  const shortChain =
    group.kind === "file" &&
    group.points.length <= 3 &&
    group.points.every((point) => point.depth !== undefined);

  const rowWidth = shortChain
    ? group.points.length * (TREE_LEAF_WIDTH + TREE_SIBLING_GAP)
    : Math.max(widest, Math.sqrt(area * TREE_ASPECT) + widest / 2);

  const items: GroupBlock["items"] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let width = 0;

  for (const item of content) {
    if (x > 0 && x + item.w > rowWidth) {
      x = 0;
      y += rowHeight + TREE_SIBLING_GAP;
      rowHeight = 0;
    }

    items.push({ ...item, x: x + pad, y: y + pad + header });
    width = Math.max(width, x + item.w);
    x += item.w + TREE_SIBLING_GAP;
    rowHeight = Math.max(rowHeight, item.h);
  }

  return {
    group,
    w: width + pad * 2,
    h: y + rowHeight + pad * 2 + header,
    items,
  };
}
