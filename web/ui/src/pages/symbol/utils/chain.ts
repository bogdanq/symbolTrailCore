import type { ChainRow } from "@/api/chain/types";

export type ChainNode = {
  symbol: string;
  file: string;
  line: number;
  role: "decl" | "call" | "ref";
  depth: number;
  originRepo: string | null;
};

export type ChainLink = {
  from: string;
  to: string;
  role: "call" | "ref";
};

type DeclSpan = {
  symbol: string;
  lineStart: number;
  lineEnd: number;
};

type Place = {
  file: string;
  line: number;
};

type StepLink = {
  from: string;
  to: string;
  role: "call" | "ref";
  originRepo: string | null;
  originFile: string | null;
  file: string;
  line: number;
};

type Reach = {
  symbol: string;
  depth: number;
  role: "decl" | "call" | "ref";
  originRepo: string | null;
  via: StepLink | null;
};

function fileKey(file: string, repo: string): string {
  return `${repo}\0${file}`;
}

function isStep(row: ChainRow): boolean {
  if (row.originSymbol === null || row.originSymbol === "") {
    return false;
  }

  if (row.role === "call") {
    return true;
  }

  return row.role === "ref" && row.access === "read";
}

function preferPlace(current: Place | undefined, row: ChainRow): Place {
  if (current === undefined) {
    return { file: row.file, line: row.line };
  }

  if (row.file < current.file) {
    return { file: row.file, line: row.line };
  }

  if (row.file === current.file && row.line < current.line) {
    return { file: row.file, line: row.line };
  }

  return current;
}

function narrowest(decls: readonly DeclSpan[], line: number): DeclSpan | null {
  let best: DeclSpan | null = null;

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

  return best;
}

function otherEnd(link: StepLink, symbol: string): string {
  if (link.from === symbol) {
    return link.to;
  }

  return link.from;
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

  if (decl) {
    return decl;
  }

  if (via && via.to === symbol) {
    return stepPlace(via);
  }

  const named = origins.get(symbol);

  if (named) {
    return named;
  }

  if (via) {
    return { file: via.file, line: via.line };
  }

  return { file: "", line: 0 };
}

export function buildChain(
  rows: readonly ChainRow[],
  rootSymbol: string,
  maxDepth?: number,
): { nodes: ChainNode[]; links: ChainLink[] } {
  const spans = new Map<string, DeclSpan[]>();
  const declPlace = new Map<string, Place>();

  for (const row of rows) {
    if (row.role !== "decl") {
      continue;
    }

    declPlace.set(row.symbol, preferPlace(declPlace.get(row.symbol), row));

    if (!Number.isFinite(row.lineStart) || !Number.isFinite(row.lineEnd)) {
      continue;
    }

    const lineStart = row.lineStart;
    const lineEnd = row.lineEnd;

    if (lineStart === null || lineEnd === null) {
      continue;
    }

    const key = fileKey(row.file, row.repo);
    const list = spans.get(key) ?? [];
    list.push({ symbol: row.symbol, lineStart, lineEnd });
    spans.set(key, list);
  }

  const steps: StepLink[] = [];
  const seenStep = new Set<string>();

  for (const row of rows) {
    if (!isStep(row) || row.originSymbol === null) {
      continue;
    }

    const decl = narrowest(
      spans.get(fileKey(row.file, row.repo)) ?? [],
      row.line,
    );

    if (decl === null) {
      continue;
    }

    const role = row.role === "call" ? "call" : "ref";
    const key = `${decl.symbol}\0${row.originSymbol}\0${role}`;

    if (seenStep.has(key)) {
      continue;
    }

    seenStep.add(key);

    steps.push({
      from: decl.symbol,
      to: row.originSymbol,
      role,
      originRepo: row.originRepo,
      originFile: row.originFile,
      file: row.file,
      line: row.line,
    });
  }

  const originPlace = new Map<string, Place>();

  for (const step of steps) {
    if (originPlace.has(step.to)) {
      continue;
    }

    originPlace.set(step.to, stepPlace(step));
  }

  const adjacent = new Map<string, StepLink[]>();

  for (const step of steps) {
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

  if (!declPlace.has(rootSymbol) && !adjacent.has(rootSymbol)) {
    return { nodes: [], links: [] };
  }

  const visited = new Set<string>([rootSymbol]);

  const queue: Reach[] = [
    {
      symbol: rootSymbol,
      depth: 0,
      role: "decl",
      originRepo: null,
      via: null,
    },
  ];

  const reached: Reach[] = [];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;

    if (current === undefined) {
      continue;
    }

    reached.push(current);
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
      const depth = current.depth + 1;

      if (visited.has(neighbor)) {
        continue;
      }

      if (maxDepth !== undefined && depth > maxDepth) {
        continue;
      }

      visited.add(neighbor);

      queue.push({
        symbol: neighbor,
        depth,
        role: link.role,
        originRepo: neighbor === link.to ? link.originRepo : null,
        via: link,
      });
    }
  }

  const nodes: ChainNode[] = [];

  for (const item of reached) {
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
    if (!visited.has(step.from) || !visited.has(step.to)) {
      continue;
    }

    links.push({ from: step.from, to: step.to, role: step.role });
  }

  return { nodes, links };
}
