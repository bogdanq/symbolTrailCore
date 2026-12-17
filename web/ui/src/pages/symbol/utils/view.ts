import type { ChainRow, PropertyContract } from "@/api/chain/types";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import { indexDeclarations } from "@/shared/utils/graph-relations";
import { nodeId } from "@/shared/utils/node-id";
import { buildChain, type ChainNode } from "./chain";
import { indexOrigins, symbolLocation } from "./origins";

type SymbolGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  chain: ChainNode[];
};

export const CHAIN_DEPTH = 5;

export { groupPlaces } from "./places";

export function testCallCount(
  rows: readonly ChainRow[],
  symbol: string,
  tests: ReadonlySet<string>,
): number {
  let count = 0;

  for (const row of rows) {
    if (row.role !== "call" || row.originSymbol !== symbol) {
      continue;
    }

    if (!tests.has(row.file)) {
      continue;
    }

    count += 1;
  }

  return count;
}

export function callerFileCount(
  rows: readonly ChainRow[],
  symbol: string,
): number {
  const files = new Set<string>();

  for (const row of rows) {
    if (row.role === "call" && row.originSymbol === symbol) {
      files.add(row.file);
    }
  }

  return files.size;
}

export function symbolGraph(
  repo: string,
  rows: readonly ChainRow[],
  symbol: string,
  contract?: PropertyContract,
): SymbolGraph {
  const graph = graphContext(
    repo,
    rows,
    contract,
  );

  const index = indexDeclarations(graph.rows);

  const built = buildChain(
    graph.rows,
    symbol,
    CHAIN_DEPTH,
    index,
    graph.contract,
  );

  const nodes = symbolNodes(
    built.nodes,
    index.bySymbol,
    graph,
  );

  const edges: CanvasEdge[] = built.links.map(({ from, to, role, site }) => ({
    from: graph.nodeId(from),
    to: graph.nodeId(to),
    kind: role,
    site,
  }));

  addParentEdges(
    nodes,
    edges,
    index.bySymbol,
    repo,
    symbol,
  );

  const { external } = graph;

  const chain = external
    ? built.nodes.map((item) =>
        item.symbol === external.symbol
          ? { ...item, symbol: external.originalSymbol }
          : item,
      )
    : built.nodes;

  return { nodes: [...nodes.values()], edges, chain };
}

function symbolNodes(
  chain: readonly ChainNode[],
  declarations: ReadonlyMap<string, ChainRow>,
  graph: ReturnType<typeof graphContext>,
) {
  const nodes = new Map<string, CanvasNode>();
  const { contract, external } = graph;
  const origins = indexOrigins(graph.rows);

  for (const item of chain) {
    const decl = declarations.get(item.symbol);

    const location =
      item.symbol === contract?.symbol
        ? { repo: contract.repo, file: contract.file }
        : symbolLocation(
            item,
            decl !== undefined,
            origins,
          );

    nodes.set(item.symbol, {
      id: graph.nodeId(item.symbol),
      label:
        external?.symbol === item.symbol
          ? external.keyName
          : (decl?.name ?? item.symbol),
      type: "symbol",
      depth: item.depth,
      ...(decl?.declKind === undefined ? {} : { declKind: decl.declKind }),
      ...location,
    });
  }

  return nodes;
}

function graphContext(
  repo: string,
  rows: readonly ChainRow[],
  contract: PropertyContract | undefined,
) {
  if (!contract || contract.repo === repo)
    return { rows, contract, nodeId: (id: string) => nodeId(repo, id) };

  const { repo: home, file, symbol } = contract;
  // В разных репозиториях поле и локальное объявление могут иметь один symbol.
  const chainSymbol = JSON.stringify([home, file, symbol]);
  const external = { ...contract, symbol: chainSymbol, originalSymbol: symbol };

  return {
    external,
    nodeId: (id: string) =>
      id === chainSymbol ? nodeId(home, symbol) : nodeId(repo, id),
    contract: external,
    rows: rows.map((row) =>
      row.originSymbol === symbol &&
      row.originFile === file &&
      (row.originRepo ?? row.repo) === home
        ? { ...row, originSymbol: chainSymbol }
        : row,
    ),
  };
}

function addParentEdges(
  nodes: Map<string, CanvasNode>,
  edges: CanvasEdge[],
  declarations: ReadonlyMap<string, ChainRow>,
  repo: string,
  symbol: string,
): void {
  const reached = new Set(nodes.keys());

  for (const decl of declarations.values()) {
    if (decl.parent === undefined || decl.parent === decl.symbol) continue;

    const parent = declarations.get(decl.parent);

    if (!parent || (!reached.has(decl.symbol) && parent.symbol !== symbol))
      continue;

    for (const item of [decl, parent]) {
      if (nodes.has(item.symbol)) continue;

      nodes.set(item.symbol, {
        id: nodeId(repo, item.symbol),
        label: item.name,
        type: "symbol",
        file: item.file,
        ...(item.declKind === undefined ? {} : { declKind: item.declKind }),
      });
    }

    edges.push({
      from: nodeId(repo, parent.symbol),
      to: nodeId(repo, decl.symbol),
      kind: "parent",
    });
  }
}
