import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { HeatRow } from "@/api/heat/types";
import type {
  CanvasEdge,
  CanvasNode,
  HeatPoint,
} from "@/shared/components/graph-canvas";
import { cycleEdgeKeys } from "@/shared/utils/cycles";
import { externalFanInByFile } from "@/shared/utils/metrics";
import { nodeId } from "@/shared/utils/node-id";
import type { DirectoryTarget } from "../types/directory";
import {
  firstFolder,
  inPrefix,
  neighborDirectory,
  parentDirectory,
} from "./prefix";

export type RepoGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  directories?: ReadonlyMap<string, DirectoryTarget>;
};

type Span = {
  symbol: string;
  lineStart: number;
  lineEnd: number;
};

type DeclIndex = {
  spans: Map<string, Span[]>;
  names: Map<string, string>;
  files: Map<string, string>;
};

type Door = {
  id: string;
  name: string;
  file: string;
};

function declIndex(rows: readonly ChainRow[]): DeclIndex {
  const spans = new Map<string, Span[]>();
  const names = new Map<string, string>();
  const files = new Map<string, string>();

  for (const row of rows) {
    if (row.role !== "decl") {
      continue;
    }

    if (!names.has(row.symbol)) {
      names.set(row.symbol, row.name);
    }

    if (!files.has(row.symbol)) {
      files.set(row.symbol, row.file);
    }

    if (row.lineStart === null || row.lineEnd === null) {
      continue;
    }

    if (!Number.isFinite(row.lineStart) || !Number.isFinite(row.lineEnd)) {
      continue;
    }

    const key = `${row.repo}\0${row.file}`;
    const list = spans.get(key) ?? [];

    list.push({
      symbol: row.symbol,
      lineStart: row.lineStart,
      lineEnd: row.lineEnd,
    });

    spans.set(key, list);
  }

  return { spans, names, files };
}

function narrowest(decls: readonly Span[], line: number): string | null {
  let best: Span | null = null;

  for (const decl of decls) {
    if (line < decl.lineStart || line > decl.lineEnd) {
      continue;
    }

    if (best === null) {
      best = decl;

      continue;
    }

    const span = decl.lineEnd - decl.lineStart;
    const bestSpan = best.lineEnd - best.lineStart;

    if (span < bestSpan || (span === bestSpan && decl.symbol < best.symbol)) {
      best = decl;
    }
  }

  return best === null ? null : best.symbol;
}

function originHere(row: ChainRow, repo: string, prefix: string): boolean {
  if (row.originFile === null || row.originSymbol === null) {
    return false;
  }

  if (row.originSymbol === "") {
    return false;
  }

  if (row.originRepo !== null && row.originRepo !== repo) {
    return false;
  }

  return inPrefix(row.originFile, prefix);
}

function calledOutside(
  rows: readonly ChainRow[],
  repo: string,
  prefix: string,
): Set<string> {
  const files = new Set<string>();

  for (const row of rows) {
    if (row.role !== "call" || row.originFile === null) {
      continue;
    }

    if (row.originRepo !== null && row.originRepo !== repo) {
      continue;
    }

    if (!inPrefix(row.originFile, prefix)) {
      continue;
    }

    if (inPrefix(row.file, prefix)) {
      continue;
    }

    files.add(row.originFile);
  }

  return files;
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
): void {
  const key = `${from}\0${to}`;

  if (seen.has(key)) {
    return;
  }

  seen.add(key);
  edges.push({ from, to });
}

function doorsOf(
  repo: string,
  files: readonly FileSlice[],
  outside: ReadonlySet<string>,
  prefix: string,
  fanIn: ReadonlyMap<string, number>,
  nodes: Map<string, CanvasNode>,
): Map<string, Door[]> {
  const byFile = new Map<string, Door[]>();

  for (const file of files) {
    if (file.repo !== repo) {
      continue;
    }

    for (const [name, site] of Object.entries(file.exports)) {
      if (!inPrefix(site.file, prefix) || !outside.has(site.file)) {
        continue;
      }

      const id = nodeId(repo, `door/${site.file}/${name}`);
      const door: Door = { id, name, file: site.file };
      const list = byFile.get(file.id) ?? [];
      list.push(door);
      byFile.set(file.id, list);
      const count = fanIn.get(site.file) ?? 0;

      addNode(nodes, {
        id,
        type: "symbol",
        label: `${name} ${site.file}:${site.line} fanIn ${count}`,
        file: site.file,
      });
    }
  }

  return byFile;
}

function fanInOf(
  rows: readonly ChainRow[],
  files: ReadonlySet<string>,
): Map<string, number> {
  const all = externalFanInByFile(rows);
  const totals = new Map<string, number>();

  for (const file of files) {
    totals.set(file, all.get(file) ?? 0);
  }

  return totals;
}

function insideGraph(
  repo: string,
  prefix: string,
  rows: readonly ChainRow[],
  nodes: Map<string, CanvasNode>,
  edges: CanvasEdge[],
  seen: Set<string>,
): void {
  const decls = declIndex(rows);

  for (const row of rows) {
    if (row.role !== "call" || row.originSymbol === null) {
      continue;
    }

    if (
      !inPrefix(row.file, prefix) ||
      !originHere(
        row,
        repo,
        prefix,
      )
    ) {
      continue;
    }

    const enclosing = narrowest(
      decls.spans.get(`${row.repo}\0${row.file}`) ?? [],
      row.line,
    );

    if (enclosing === null) {
      continue;
    }

    const caller = enclosing;
    const callee = row.originSymbol;
    const callerFile = decls.files.get(caller) ?? row.file;
    const calleeFile = decls.files.get(callee) ?? row.originFile ?? row.file;

    addNode(nodes, {
      id: nodeId(repo, caller),
      type: "symbol",
      label: decls.names.get(caller) ?? row.name,
      file: callerFile,
    });

    addNode(nodes, {
      id: nodeId(repo, callee),
      type: "symbol",
      label: decls.names.get(callee) ?? row.name,
      file: calleeFile,
    });

    addEdge(
      edges,
      seen,
      nodeId(repo, caller),
      nodeId(repo, callee),
    );
  }
}

function neighborKey(
  prefix: string,
  target: string,
  otherRepo: string | null,
): string {
  if (otherRepo !== null) {
    return `${otherRepo}/${firstFolder(target)}`;
  }

  return neighborDirectory(prefix, target);
}

function neighborGraph(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  doors: ReadonlyMap<string, readonly Door[]>,
  nodes: Map<string, CanvasNode>,
  edges: CanvasEdge[],
  seen: Set<string>,
  directories: Map<string, DirectoryTarget>,
): void {
  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) {
      continue;
    }

    const sources = doors.get(file.id) ?? [];

    for (const edge of file.out) {
      const targetRepo = edge.repo ?? file.repo;
      const sameRepo = targetRepo === repo;

      if (sameRepo && inPrefix(edge.to, prefix)) {
        continue;
      }

      const directory = neighborKey(
        prefix,
        edge.to,
        sameRepo ? null : targetRepo,
      );

      const neighbor = nodeId(repo, `dir/${directory}`);

      directories.set(neighbor, {
        repo: targetRepo,
        path: sameRepo ? directory : firstFolder(edge.to),
      });

      addNode(nodes, {
        id: neighbor,
        type: "file",
        label: directory,
      });

      if (sources.length > 0) {
        for (const door of sources) {
          addEdge(
            edges,
            seen,
            door.id,
            neighbor,
          );
        }

        continue;
      }

      const directoryId = parentDirectory(file.id);
      const from = nodeId(repo, `dir/${directoryId}`);
      directories.set(from, { repo, path: directoryId });

      addNode(nodes, {
        id: from,
        type: "file",
        label: directoryId === "" ? "." : directoryId,
      });

      addEdge(
        edges,
        seen,
        from,
        neighbor,
      );
    }
  }
}

function testNodeIds(files: readonly FileSlice[]): Set<string> {
  const ids = new Set<string>();

  for (const file of files) {
    if (file.tag === "test") {
      ids.add(nodeId(file.repo, file.id));
    }
  }

  return ids;
}

function rowHidden(row: ChainRow, hidden: ReadonlySet<string>): boolean {
  if (hidden.has(nodeId(row.repo, row.file))) {
    return true;
  }

  if (row.originFile === null) {
    return false;
  }

  return hidden.has(nodeId(row.originRepo ?? row.repo, row.originFile));
}

function filesWithoutTests(
  files: readonly FileSlice[],
  hidden: ReadonlySet<string>,
): FileSlice[] {
  const list: FileSlice[] = [];

  for (const file of files) {
    if (hidden.has(nodeId(file.repo, file.id))) {
      continue;
    }

    list.push(file);
  }

  return list;
}

function rowsWithoutTests(
  rows: readonly ChainRow[],
  hidden: ReadonlySet<string>,
): ChainRow[] {
  const list: ChainRow[] = [];

  for (const row of rows) {
    if (rowHidden(row, hidden)) {
      continue;
    }

    list.push(row);
  }

  return list;
}

export function mapView(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  rows: readonly ChainRow[],
  hideTest: boolean,
): RepoGraph {
  const nodes = new Map<string, CanvasNode>();
  const directories = new Map<string, DirectoryTarget>();
  const edges: CanvasEdge[] = [];
  const seen = new Set<string>();
  const hidden = hideTest ? testNodeIds(files) : null;
  const shownFiles = hidden === null ? files : filesWithoutTests(files, hidden);
  const shownRows = hidden === null ? rows : rowsWithoutTests(rows, hidden);

  const outside = calledOutside(
    shownRows,
    repo,
    prefix,
  );

  const fanIn = fanInOf(shownRows, outside);

  const doors = doorsOf(
    repo,
    shownFiles,
    outside,
    prefix,
    fanIn,
    nodes,
  );

  insideGraph(
    repo,
    prefix,
    shownRows,
    nodes,
    edges,
    seen,
  );

  neighborGraph(
    repo,
    prefix,
    shownFiles,
    doors,
    nodes,
    edges,
    seen,
    directories,
  );

  return { nodes: [...nodes.values()], edges, directories };
}

export function cycleView(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  hideTest: boolean,
): RepoGraph {
  const nodes = new Map<string, CanvasNode>();
  const raw: CanvasEdge[] = [];
  const seen = new Set<string>();
  const hidden = hideTest ? testNodeIds(files) : null;

  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) {
      continue;
    }

    const from = nodeId(repo, file.id);

    if (hidden !== null && hidden.has(from)) {
      continue;
    }

    addNode(nodes, {
      id: from,
      type: "file",
      label: file.id,
      file: file.id,
    });

    for (const edge of file.out) {
      if (edge.kind !== "import" && edge.kind !== "reexport") {
        continue;
      }

      const targetRepo = edge.repo ?? file.repo;
      const to = nodeId(targetRepo, edge.to);

      if (hidden !== null && hidden.has(to)) {
        continue;
      }

      if (!nodes.has(to)) {
        addNode(nodes, {
          id: to,
          type: "file",
          label: edge.to,
          file: edge.to,
        });
      }

      addEdge(
        raw,
        seen,
        from,
        to,
      );
    }
  }

  const cycles = cycleEdgeKeys(raw);
  const edges: CanvasEdge[] = [];
  const keep = new Set<string>();

  for (const edge of raw) {
    const key = `${edge.from}\0${edge.to}`;

    if (!cycles.has(key)) {
      continue;
    }

    keep.add(edge.from);
    keep.add(edge.to);

    edges.push({
      from: edge.from,
      to: edge.to,
      cycle: true,
    });
  }

  const cycleNodes: CanvasNode[] = [];

  for (const node of nodes.values()) {
    if (!keep.has(node.id)) {
      continue;
    }

    cycleNodes.push(node);
  }

  return { nodes: cycleNodes, edges };
}

export function heatPoints(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  heat: readonly HeatRow[],
  hideTest: boolean,
): HeatPoint[] {
  const byId = new Map<string, HeatRow>();

  for (const row of heat) {
    if (!byId.has(row.id)) {
      byId.set(row.id, row);
    }
  }

  const points: HeatPoint[] = [];

  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) {
      continue;
    }

    if (hideTest && file.tag === "test") {
      continue;
    }

    const row = byId.get(file.id);

    points.push({
      id: nodeId(repo, file.id),
      label: file.id,
      lines: row?.lines ?? null,
      shas: row?.shas ?? 0,
      size: row?.size ?? file.size,
    });
  }

  return points;
}
