import type { ChainRow } from "@/api/chain/types";
import type { SymbolPlace } from "@/api/symbols/types";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import { nodeId } from "@/shared/utils/node-id";
import { buildChain } from "./chain";
import type { ChainNode } from "./chain";
import { indexOrigins, symbolLocation } from "./origins";

export type SymbolGraph = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  chain: ChainNode[];
};

export const CHAIN_DEPTH = 5;

export type PlaceGroup = {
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
): SymbolGraph {
  const built = buildChain(
    rows,
    symbol,
    CHAIN_DEPTH,
  );

  const names = declNames(rows);
  const nodes: CanvasNode[] = [];
  const origins = indexOrigins(rows);

  for (const item of built.nodes) {
    const node: CanvasNode = {
      id: nodeId(repo, item.symbol),
      label: chainLabel(item, names.get(item.symbol)),
      type: "symbol",
      depth: item.depth,
    };

    const location = symbolLocation(
      item,
      names.has(item.symbol),
      origins,
    );

    Object.assign(node, location);

    nodes.push(node);
  }

  const edges: CanvasEdge[] = [];

  for (const link of built.links) {
    edges.push({
      from: nodeId(repo, link.from),
      to: nodeId(repo, link.to),
    });
  }

  return { nodes, edges, chain: built.nodes };
}

export function groupPlaces(places: readonly SymbolPlace[]): PlaceGroup[] {
  const order: string[] = [];
  const grouped = new Map<string, SymbolPlace[]>();

  for (const place of places) {
    const form =
      place.role === "call"
        ? `${place.name}(${place.args.join(", ")})`
        : place.name;

    const list = grouped.get(form);

    if (list) {
      list.push(place);
    }

    else {
      order.push(form);
      grouped.set(form, [place]);
    }
  }

  const groups: PlaceGroup[] = [];

  for (const form of order) {
    const list = grouped.get(form);

    if (list) {
      groups.push({ form, places: list });
    }
  }

  return groups;
}

function declNames(rows: readonly ChainRow[]): Map<string, string> {
  const names = new Map<string, string>();

  for (const row of rows) {
    if (row.role === "decl" && !names.has(row.symbol)) {
      names.set(row.symbol, row.name);
    }
  }

  return names;
}

function chainLabel(node: ChainNode, name: string | undefined): string {
  const title = name ?? node.symbol;
  const parts = [title, node.file, String(node.line), node.role];

  if (node.originRepo !== null) {
    parts.push(node.originRepo);
  }

  return parts.join(" ");
}
