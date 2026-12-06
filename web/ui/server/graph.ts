import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { GraphPage } from "../src/api/graph/types.ts";
import type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
} from "../src/shared/components/graph-canvas.tsx";
import {
  canvasGraph,
  canvasPoints,
} from "../src/pages/repo/utils/repo-view.ts";
import { fileCanvas } from "../src/pages/file/utils/view.ts";
import { symbolGraph } from "../src/pages/symbol/utils/view.ts";
import {
  repoView,
  repoCycleView,
  fileView,
  cycleView,
} from "../src/pages/world/utils/view.ts";
import { cycleComponentCount } from "../src/shared/utils/cycles.ts";
import { readFiles } from "./files.ts";
import { readHeat } from "./heat.ts";
import { readRepos } from "./repos.ts";
import { SliceNotFound } from "./sql-util.ts";
import { readRepoMap } from "./repo-map.ts";
import { cachedGraphJson } from "./graph-cache.ts";
import { readSymbolGraphRows } from "./symbol-graph.ts";
import { readPropertyContract } from "./property-contract.ts";

const GRAPH_KINDS = new Set([
  "world-repos",
  "world-repo-cycles",
  "world-files",
  "world-cycles",
  "repo-map",
  "repo-cycles",
  "repo-heat",
  "file",
  "symbol",
]);

export class GraphRequestError extends Error {}

type GraphData = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  heat: HeatPoint[];
  layout: GraphPage["layout"];
  cycles: number;
};

type GraphRequest = {
  kind: string;
  repo: string;
  file: string;
  symbol: string;
  prefix: string;
  hidden: boolean;
};

export function readGraphJson(db: IndexDb, query: URLSearchParams): Buffer {
  return cachedGraphJson(
    db,
    query,
    graphReader(db, query),
  );
}

function graphReader(db: IndexDb, query: URLSearchParams): () => GraphPage {
  const kind = query.get("kind") ?? "world-repos";

  if (!GRAPH_KINDS.has(kind))
    throw new GraphRequestError("неизвестный вид графа");

  const request = {
    kind,
    repo: query.get("repo") ?? "",
    file: query.get("file") ?? "",
    symbol: query.get("symbol") ?? "",
    prefix: query.get("prefix") ?? "",
    hidden: query.get("test") === "0",
  };

  return () => {
    const graph = buildGraph(db, request);

    return {
      ...graph,
      totalNodes: graph.nodes.length,
      totalEdges: graph.edges.length,
    };
  };
}

function buildGraph(
  db: IndexDb,
  { kind, repo, file, symbol, prefix, hidden }: GraphRequest,
): GraphData {
  if (kind === "repo-map") {
    const { nodes, edges } = readRepoMap(
      db,
      repo,
      prefix,
      hidden,
    );

    return {
      nodes,
      edges,
      layout: "graph",
      cycles: 0,
      heat: [],
    };
  }

  if (kind === "world-repos" || kind === "world-repo-cycles") {
    const repos = readRepos(db);

    const view =
      kind === "world-repos" ? repoView(repos) : repoCycleView(repos);

    return { ...view, cycles: view.cycles ?? 0, heat: [] };
  }

  if (kind === "symbol") {
    const rows = readSymbolGraphRows(db, repo);

    const contract = readPropertyContract(
      db,
      repo,
      file,
      symbol,
    );

    const view = symbolGraph(
      repo,
      rows,
      symbol,
      contract,
    );

    return { ...view, layout: "graph", cycles: 0, heat: [] };
  }

  const files = readFiles(
    db,
    true,
    false,
  );

  if (kind === "world-files" || kind === "world-cycles") {
    const view =
      kind === "world-files"
        ? fileView(files, hidden)
        : cycleView(files, hidden);

    return {
      ...view,
      cycles: kind === "world-cycles" ? cycleComponentCount(view.edges) : 0,
      heat: [],
    };
  }

  if (kind === "file") {
    const center = files.find((item) => item.repo === repo && item.id === file);

    if (!center) throw new SliceNotFound();

    return {
      ...fileCanvas(
        center,
        center.repo,
        files,
      ),
      layout: "graph",
      cycles: 0,
      heat: [],
    };
  }

  const view = kind === "repo-cycles" ? "cycles" : "heat";

  const graph = canvasGraph(
    view,
    repo,
    prefix,
    files,
    [],
    hidden,
  );

  const heat =
    view === "heat"
      ? canvasPoints(
          repo,
          prefix,
          files,
          readHeat(
            db,
            repo,
            prefix,
          ),
          hidden,
        )
      : [];

  return {
    nodes:
      view === "heat"
        ? heat.map((point) => ({
            id: point.id,
            label: point.label,
            type: "file" as const,
          }))
        : graph.nodes,
    edges: graph.edges,
    heat,
    layout: view === "heat" ? "heat" : "graph",
    cycles: view === "cycles" ? cycleComponentCount(graph.edges) : 0,
  };
}
