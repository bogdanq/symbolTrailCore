import type { CanvasNode } from "../types";
import type { LayoutFrame, LayoutPoint } from "./types";

const NODE_SPAN = 0.9;

export type Group = {
  kind: LayoutFrame["kind"] | null;
  label: string;
  children: Map<string, Group>;
  points: LayoutPoint[];
};

export type GroupBlock = {
  group: Group;
  w: number;
  h: number;
  items: {
    content: GroupBlock | LayoutPoint;
    x: number;
    y: number;
    w: number;
    h: number;
  }[];
};

function childGroup(
  parent: Group,
  kind: LayoutFrame["kind"],
  label: string,
): Group {
  const key = `${kind}\0${label}`;
  const found = parent.children.get(key);

  if (found !== undefined) return found;

  const created: Group = { kind, label, children: new Map(), points: [] };
  parent.children.set(key, created);

  return created;
}

function groupOf(root: Group, node: CanvasNode): Group {
  if (node.type === "repo") return root;

  const colon = node.id.indexOf(":");

  const repo = node.repo ?? (colon > 0 ? node.id.slice(0, colon) : "");

  let group =
    repo === ""
      ? root
      : childGroup(
          root,
          "repo",
          repo,
        );

  const file =
    node.file ??
    (node.type === "file" ? node.id.slice(colon < 0 ? 0 : colon + 1) : "");

  const parts = (node.folder ?? file).split("/").filter((part) => part !== "");

  const folders = node.folder === undefined ? parts.slice(0, -1) : parts;

  for (const folder of folders) {
    group = childGroup(
      group,
      "folder",
      folder,
    );
  }

  const name = parts.at(-1);

  if (
    node.type === "symbol" &&
    node.folder === undefined &&
    name !== undefined
  ) {
    group = childGroup(
      group,
      "file",
      name,
    );
  }

  return group;
}

export function buildHierarchy(
  nodes: readonly CanvasNode[],
  spans?: ReadonlyMap<string, number>,
): Group {
  const root: Group = {
    kind: null,
    label: "",
    children: new Map(),
    points: [],
  };

  const seen = new Set<string>();

  for (const node of nodes) {
    if (seen.has(node.id)) continue;

    seen.add(node.id);

    groupOf(root, node).points.push({
      id: node.id,
      x: 0,
      y: 0,
      span: spans?.get(node.id) ?? NODE_SPAN,
      ...(node.depth === undefined ? {} : { depth: node.depth }),
    });
  }

  return root;
}
