import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { CodeMark } from "@/shared/components/code-block";
import type { Crumb } from "@/shared/components/crumbs";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import { fileHref, symbolHref } from "@/shared/utils/address";
import { cycleEdgeKeys } from "@/shared/utils/cycles";
import { nodeId } from "@/shared/utils/node-id";

type FileGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
};

type Pair = {
  from: string;
  to: string;
};

export function edgeKindLabel(kind: string): string {
  if (kind === "reexport") {
    return "реэкспорт";
  }

  if (kind === "import") {
    return "импорт";
  }

  return kind;
}

export function crumbItems(
  world: string,
  repo: string,
  fileId: string,
): Crumb[] {
  const worldHref = `/w/${encodeURIComponent(world)}`;
  const repoHref = `${worldHref}/r/${encodeURIComponent(repo)}`;

  const items: Crumb[] = [
    { label: world, to: worldHref },
    { label: repo, to: repoHref, kind: "repo" },
  ];

  const parts = fileId.split("/");
  const name = parts[parts.length - 1] ?? fileId;
  let prefix = "";

  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];

    if (part === undefined || part === "") {
      continue;
    }

    prefix = prefix === "" ? part : `${prefix}/${part}`;

    items.push({
      label: part,
      to: `${repoHref}?prefix=${encodeURIComponent(prefix)}`,
      kind: "folder",
    });
  }

  items.push({
    label: name,
    to: fileHref(
      world,
      repo,
      fileId,
    ),
    kind: "file",
  });

  return items;
}

export function readLine(value: string | null): number {
  if (value === null || !/^[1-9]\d*$/.test(value)) {
    return 0;
  }

  const line = Number(value);

  if (!Number.isSafeInteger(line)) {
    return 0;
  }

  return line;
}

export function withLine(prev: URLSearchParams, line: number): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set("line", String(line));

  return next;
}

function repoImportEdges(files: readonly FileSlice[], repo: string): Pair[] {
  const edges: Pair[] = [];

  for (const file of files) {
    if (file.repo !== repo) {
      continue;
    }

    const from = nodeId(file.repo, file.id);

    for (const edge of file.out) {
      edges.push({
        from,
        to: nodeId(edge.repo ?? file.repo, edge.to),
      });
    }
  }

  return edges;
}

export function fileCanvas(
  file: FileSlice,
  repo: string,
  files: readonly FileSlice[],
): FileGraph {
  const cycles = cycleEdgeKeys(repoImportEdges(files, repo));
  const nodes = new Map<string, CanvasNode>();
  const center = nodeId(repo, file.id);

  nodes.set(center, {
    id: center,
    label: file.id,
    type: "file",
    file: file.id,
  });

  const edges: CanvasEdge[] = [];
  const seen = new Set<string>();

  for (const edge of file.in) {
    const id = nodeId(edge.repo ?? repo, edge.from);

    addNode(nodes, {
      id,
      type: "file",
      label: edge.repo ? `${edge.from} ${edge.repo}` : edge.from,
      file: edge.from,
    });

    addEdge(
      edges,
      seen,
      id,
      center,
      cycles,
      edge.kind,
    );
  }

  for (const edge of file.out) {
    const id = nodeId(edge.repo ?? file.repo, edge.to);

    addNode(nodes, {
      id,
      type: "file",
      label: edge.repo ? `${edge.to} ${edge.repo}` : edge.to,
      file: edge.to,
    });

    addEdge(
      edges,
      seen,
      center,
      id,
      cycles,
      edge.kind,
    );
  }

  return { nodes: [...nodes.values()], edges };
}

export function fileMarks(
  rows: readonly ChainRow[],
  world: string,
  repo: string,
  fileId: string,
): CodeMark[] {
  const marks: CodeMark[] = [];

  for (const row of rows) {
    if (row.repo !== repo || row.file !== fileId) {
      continue;
    }

    if (row.role !== "decl" && row.role !== "call") {
      continue;
    }

    marks.push({
      line: row.line,
      tone: row.role,
      row,
      href: markHref(world, row),
    });
  }

  return marks;
}

function markHref(world: string, row: ChainRow): string | undefined {
  if (row.role === "decl") {
    return symbolHref(
      world,
      row.repo,
      row.file,
      row.symbol,
      row.line,
    );
  }

  if (!row.originFile || !row.originSymbol) return undefined;

  return symbolHref(
    world,
    row.originRepo ?? row.repo,
    row.originFile,
    row.originSymbol,
  );
}

function addNode(nodes: Map<string, CanvasNode>, node: CanvasNode): void {
  if (nodes.has(node.id)) {
    return;
  }

  nodes.set(node.id, node);
}

function addEdge(
  edges: CanvasEdge[],
  seen: Set<string>,
  from: string,
  to: string,
  cycles: ReadonlySet<string>,
  kind: CanvasEdge["kind"],
): void {
  const key = `${from}\0${to}\0${kind}`;

  if (seen.has(key)) {
    return;
  }

  seen.add(key);

  edges.push({
    from,
    to,
    kind,
    cycle: cycles.has(`${from}\0${to}`),
  });
}
