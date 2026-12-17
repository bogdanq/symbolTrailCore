import type { ChainRow, PropertyContract } from "@/api/chain/types";
import { indexDeclarations } from "@/shared/utils/graph-relations";
import { chainSteps, type StepLink } from "./chain-steps";

export type ChainNode = {
  symbol: string;
  file: string;
  line: number;
  role: ChainRow["role"];
  depth: number;
  originRepo: string | null;
};

type ChainLink = {
  from: string;
  to: string;
  role: StepLink["role"];
  site: { name: string; line: number };
};

type Place = Pick<ChainRow, "file" | "line">;

type Reach = {
  symbol: string;
  depth: number;
  role: ChainRow["role"];
  originRepo: string | null;
  via: StepLink | null;
};

function declarationPlaces(
  byFile: ReturnType<typeof indexDeclarations>["byFile"],
) {
  const places = new Map<string, Place>();

  for (const file of byFile.values()) {
    for (const row of file) {
      const current = places.get(row.symbol);

      if (
        !current ||
        row.file < current.file ||
        (row.file === current.file && row.line < current.line)
      ) {
        places.set(row.symbol, row);
      }
    }
  }

  return places;
}

function otherEnd(link: StepLink, symbol: string): string {
  return link.from === symbol ? link.to : link.from;
}

function compareLinks(symbol: string, left: StepLink, right: StepLink): number {
  const leftEnd = otherEnd(left, symbol);
  const rightEnd = otherEnd(right, symbol);

  if (leftEnd !== rightEnd) {
    return leftEnd < rightEnd ? -1 : 1;
  }

  if (left.role !== right.role) {
    return left.role < right.role ? -1 : 1;
  }

  if (left.from !== right.from) {
    return left.from < right.from ? -1 : 1;
  }

  if (left.to !== right.to) {
    return left.to < right.to ? -1 : 1;
  }

  return 0;
}

function stepPlace(step: StepLink): Place {
  if (step.originFile && step.originFile !== step.file) {
    return { file: step.file, line: step.line };
  }

  return {
    file: step.originFile ?? step.file,
    line: step.line,
  };
}

function placeOf(
  symbol: string,
  via: StepLink | null,
  decls: ReadonlyMap<string, Place>,
  origins: ReadonlyMap<string, Place>,
): Place {
  const decl = decls.get(symbol);

  if (decl) return decl;

  if (via?.to === symbol) return stepPlace(via);

  return origins.get(symbol) ?? via ?? { file: "", line: 0 };
}

function indexSteps(steps: readonly StepLink[]) {
  const originPlace = new Map<string, Place>();
  const adjacent = new Map<string, StepLink[]>();

  for (const step of steps) {
    if (!originPlace.has(step.to)) originPlace.set(step.to, stepPlace(step));

    const fromList = adjacent.get(step.from) ?? [];
    fromList.push(step);
    adjacent.set(step.from, fromList);

    if (step.to === step.from) {
      continue;
    }

    const toList = adjacent.get(step.to) ?? [];
    toList.push(step);
    adjacent.set(step.to, toList);
  }

  return { adjacent, originPlace };
}

function walkChain(
  adjacent: ReadonlyMap<string, readonly StepLink[]>,
  rootSymbol: string,
  maxDepth: number | undefined,
): Map<string, Reach> {
  const root: Reach = {
    symbol: rootSymbol,
    depth: 0,
    role: "decl",
    originRepo: null,
    via: null,
  };

  const reached = new Map([[rootSymbol, root]]);
  const queue = [root];

  for (const current of queue) {
    const depth = current.depth + 1;

    if (maxDepth !== undefined && depth > maxDepth) continue;

    const links = adjacent.get(current.symbol) ?? [];

    const ordered = [...links].sort((left, right) =>
      compareLinks(
        current.symbol,
        left,
        right,
      ),
    );

    for (const link of ordered) {
      const neighbor = otherEnd(link, current.symbol);

      if (reached.has(neighbor)) continue;

      const next: Reach = {
        symbol: neighbor,
        depth,
        role: link.role === "result" ? "decl" : link.role,
        originRepo: neighbor === link.to ? link.originRepo : null,
        via: link,
      };

      reached.set(neighbor, next);
      queue.push(next);
    }
  }

  return reached;
}

export function buildChain(
  rows: readonly ChainRow[],
  rootSymbol: string,
  maxDepth?: number,
  index = indexDeclarations(rows),
  contract?: PropertyContract,
): { nodes: ChainNode[]; links: ChainLink[] } {
  const steps = chainSteps(
    rows,
    index,
    rootSymbol,
    contract,
  );

  const { adjacent, originPlace } = indexSteps(steps);

  if (!index.bySymbol.has(rootSymbol) && !adjacent.has(rootSymbol)) {
    return { nodes: [], links: [] };
  }

  const reached = walkChain(
    adjacent,
    rootSymbol,
    maxDepth,
  );

  const declPlace = declarationPlaces(index.byFile);
  const nodes: ChainNode[] = [];

  for (const item of reached.values()) {
    const place = placeOf(
      item.symbol,
      item.via,
      declPlace,
      originPlace,
    );

    nodes.push({
      symbol: item.symbol,
      file: place.file,
      line: place.line,
      role: item.role,
      depth: item.depth,
      originRepo: item.originRepo,
    });
  }

  const links: ChainLink[] = [];

  for (const step of steps) {
    if (!reached.has(step.from) || !reached.has(step.to)) {
      continue;
    }

    links.push({
      from: step.from,
      to: step.to,
      role: step.role,
      site: { name: step.name, line: step.line },
    });
  }

  return { nodes, links };
}
