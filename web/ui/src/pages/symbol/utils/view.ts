import type { ChainRow, PropertyContract } from "@/api/chain/types";
import type { SymbolPlace } from "@/api/symbols/types";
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

type PlaceGroup = {
  role: SymbolPlace["role"];
  form: string;
  places: SymbolPlace[];
};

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
  const external = externalPropertyContract(
    repo,
    rows,
    contract,
  );

  const graphRows = external?.rows ?? rows;
  const graphContract = external?.contract ?? contract;
  const index = indexDeclarations(graphRows);

  const built = buildChain(
    graphRows,
    symbol,
    CHAIN_DEPTH,
    index,
    graphContract,
  );

  const declarations = index.bySymbol;
  const nodes = new Map<string, CanvasNode>();
  const origins = indexOrigins(graphRows);

  const graphNodeId = (id: string) =>
    external?.contract.symbol === id ? external.nodeId : nodeId(repo, id);

  for (const item of built.nodes) {
    const decl = declarations.get(item.symbol);

    const location =
      item.symbol === graphContract?.symbol
        ? { repo: graphContract.repo, file: graphContract.file }
        : symbolLocation(
            item,
            decl !== undefined,
            origins,
          );

    nodes.set(item.symbol, {
      id: graphNodeId(item.symbol),
      label:
        external?.contract.symbol === item.symbol
          ? external.contract.keyName
          : (decl?.name ?? item.symbol),
      type: "symbol",
      depth: item.depth,
      ...(decl?.declKind === undefined ? {} : { declKind: decl.declKind }),
      ...location,
    });
  }

  const edges: CanvasEdge[] = built.links.map(({ from, to, role, site }) => ({
    from: graphNodeId(from),
    to: graphNodeId(to),
    kind: role,
    site,
  }));

  addParentEdges(
    nodes,
    edges,
    declarations,
    repo,
    symbol,
  );

  const chain = external
    ? built.nodes.map((item) =>
        item.symbol === external.contract.symbol
          ? { ...item, symbol: external.originalSymbol }
          : item,
      )
    : built.nodes;

  return { nodes: [...nodes.values()], edges, chain };
}

function externalPropertyContract(
  repo: string,
  rows: readonly ChainRow[],
  contract: PropertyContract | undefined,
) {
  if (!contract || contract.repo === repo) return undefined;

  const { repo: home, file, symbol } = contract;
  // В разных репозиториях поле и локальное объявление могут иметь один symbol.
  const chainSymbol = JSON.stringify([home, file, symbol]);

  return {
    originalSymbol: symbol,
    nodeId: nodeId(home, symbol),
    contract: { ...contract, symbol: chainSymbol },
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

export function groupPlaces(places: readonly SymbolPlace[]): PlaceGroup[] {
  const grouped = new Map<string, PlaceGroup>();

  for (const place of places) {
    const form =
      place.role === "call"
        ? `${place.name}(${place.args.join(", ")})`
        : place.name;

    const key = `${place.role}:${form}`;
    const group = grouped.get(key);

    if (group) {
      group.places.push(place);
    }

    else {
      grouped.set(key, { role: place.role, form, places: [place] });
    }
  }

  return [...grouped.values()];
}
