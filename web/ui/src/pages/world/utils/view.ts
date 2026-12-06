import type { FileSlice } from "@/api/files/types";
import type { RepoSlice } from "@/api/repos/types";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import { cycleComponentCount, cycleEdgeKeys } from "@/shared/utils/cycles";
import { nodeId } from "@/shared/utils/node-id";

type GraphView = {
  layout: "graph" | "folders";
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  cycles?: number;
};

export function repoView(repos: readonly RepoSlice[]): GraphView {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];

  for (const repo of repos) {
    nodes.push({ id: repo.name, label: repo.name, type: "repo" });

    for (const edge of repo.out ?? []) {
      edges.push({ from: repo.name, to: edge.to, kind: edge.kind });
    }
  }

  return { layout: "graph", nodes, edges };
}

/**
 * Циклы на уровне снимков: узлы — репозитории, рёбра — свёртка `out.to`.
 * Остаются только рёбра внутри SCC. Сток без обратной стрелки не рисуется.
 */
export function repoCycleView(repos: readonly RepoSlice[]): GraphView {
  const raw: CanvasEdge[] = [];
  const seen = new Set<string>();

  for (const repo of repos) {
    for (const edge of repo.out ?? []) {
      const key = `${repo.name}\0${edge.to}\0${edge.kind}`;

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      raw.push({ from: repo.name, to: edge.to, kind: edge.kind });
    }
  }

  const cycles = cycleEdgeKeys(raw);
  const edges: CanvasEdge[] = [];
  const keep = new Set<string>();

  for (const edge of raw) {
    if (!cycles.has(`${edge.from}\0${edge.to}`)) {
      continue;
    }

    keep.add(edge.from);
    keep.add(edge.to);
    edges.push({ ...edge, cycle: true });
  }

  const nodes: CanvasNode[] = [];

  for (const repo of repos) {
    if (!keep.has(repo.name)) {
      continue;
    }

    nodes.push({ id: repo.name, label: repo.name, type: "repo" });
  }

  return {
    layout: "graph",
    nodes,
    edges,
    cycles: cycleComponentCount(raw),
  };
}

function fileLabel(file: string): string {
  const index = file.lastIndexOf("/");

  if (index < 0 || index === file.length - 1) {
    return file;
  }

  return file.slice(index + 1);
}

function visibleFiles(
  files: readonly FileSlice[],
  hideTest: boolean,
): FileSlice[] {
  const seen = new Set<string>();
  const list: FileSlice[] = [];

  for (const file of files) {
    if (hideTest && file.tag === "test") {
      continue;
    }

    const id = nodeId(file.repo, file.id);

    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    list.push(file);
  }

  return list;
}

export function fileView(
  files: readonly FileSlice[],
  hideTest: boolean,
): GraphView {
  const visible = visibleFiles(files, hideTest);
  const ids = new Set<string>();
  const nodes: CanvasNode[] = [];

  for (const file of visible) {
    const id = nodeId(file.repo, file.id);
    ids.add(id);
    nodes.push({ id, label: file.id, type: "file", file: file.id });
  }

  const edges: CanvasEdge[] = [];

  for (const file of visible) {
    const from = nodeId(file.repo, file.id);

    for (const edge of file.out) {
      const to = nodeId(edge.repo ?? file.repo, edge.to);

      if (!ids.has(from) || !ids.has(to)) {
        continue;
      }

      edges.push({ from, to, kind: edge.kind });
    }
  }

  return { layout: "folders", nodes, edges };
}

/**
 * Циклы между файлами по всем репо сразу: граф строится из `file.out` каждого
 * снимка с кросс-репо целью (`edge.repo`), остаются только рёбра внутри SCC.
 * Кольцо `a.js (repo A) → b.js (repo B) → a.js` замыкается, чего нет на странице
 * одного репо.
 */
export function cycleView(
  files: readonly FileSlice[],
  hideTest: boolean,
): GraphView {
  const visible = visibleFiles(files, hideTest);
  const ids = new Set<string>();
  const nodeById = new Map<string, CanvasNode>();

  for (const file of visible) {
    const id = nodeId(file.repo, file.id);
    ids.add(id);

    nodeById.set(id, {
      id,
      label: fileLabel(file.id),
      type: "file",
      file: file.id,
    });
  }

  const raw: CanvasEdge[] = [];
  const seen = new Set<string>();

  for (const file of visible) {
    const from = nodeId(file.repo, file.id);

    for (const edge of file.out) {
      if (edge.kind !== "import" && edge.kind !== "reexport") {
        continue;
      }

      const to = nodeId(edge.repo ?? file.repo, edge.to);

      if (!ids.has(from) || !ids.has(to)) {
        continue;
      }

      const key = `${from}\0${to}\0${edge.kind}`;

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      raw.push({ from, to, kind: edge.kind });
    }
  }

  const cycles = cycleEdgeKeys(raw);
  const edges: CanvasEdge[] = [];
  const keep = new Set<string>();

  for (const edge of raw) {
    if (!cycles.has(`${edge.from}\0${edge.to}`)) {
      continue;
    }

    keep.add(edge.from);
    keep.add(edge.to);
    edges.push({ ...edge, cycle: true });
  }

  const nodes: CanvasNode[] = [];

  for (const [id, node] of nodeById) {
    if (keep.has(id)) {
      nodes.push(node);
    }
  }

  return { layout: "folders", nodes, edges };
}
