import type { ChainRow } from "@/api/chain/types";
import type { HeatRow } from "@/api/heat/types";

type DeclSpan = {
  symbol: string;
  lineStart: number;
  lineEnd: number;
};

type SpanEvent = {
  at: number;
  order: number;
  span: DeclSpan | null;
};

function fileKey(repo: string, file: string): string {
  return `${repo}\0${file}`;
}

export function heatOf(
  rows: readonly HeatRow[],
  id: string,
): HeatRow | undefined {
  for (const row of rows) {
    if (row.id === id) {
      return row;
    }
  }

  return undefined;
}

export function externalFanInByFile(
  rows: readonly ChainRow[],
): Map<string, number> {
  const totals = new Map<string, number>();

  for (const row of rows) {
    if (row.role !== "call") {
      continue;
    }

    if (
      row.originFile === null ||
      row.originSymbol === null ||
      row.originSymbol === ""
    ) {
      continue;
    }

    if (row.file === row.originFile) {
      continue;
    }

    totals.set(row.originFile, (totals.get(row.originFile) ?? 0) + 1);
  }

  return totals;
}

export function externalFileFanIn(
  rows: readonly ChainRow[],
  fileId: string,
): number {
  return externalFanInByFile(rows).get(fileId) ?? 0;
}

export function symbolFanIn(rows: readonly ChainRow[], symbol: string): number {
  let count = 0;

  for (const row of rows) {
    if (row.role === "call" && row.originSymbol === symbol) {
      count += 1;
    }
  }

  return count;
}

export function symbolFanOut(
  rows: readonly ChainRow[],
  symbol: string,
): number {
  const spans = spansByFile(rows);
  const linesByFile = new Map<string, number[]>();

  for (const row of rows) {
    if (row.role !== "call") {
      continue;
    }

    if (row.originSymbol === null || row.originSymbol === "") {
      continue;
    }

    const key = fileKey(row.repo, row.file);
    const lines = linesByFile.get(key) ?? [];
    lines.push(row.line);
    linesByFile.set(key, lines);
  }

  let count = 0;

  for (const [key, lines] of linesByFile) {
    const decls = spans.get(key);

    if (decls === undefined || decls.length === 0) {
      continue;
    }

    count += countInSpans(
      decls,
      lines,
      symbol,
    );
  }

  return count;
}

export function prodCallMissing(
  rows: readonly ChainRow[],
  symbol: string,
  tests: ReadonlySet<string>,
): boolean {
  for (const row of rows) {
    if (row.role !== "call" || row.originSymbol !== symbol) {
      continue;
    }

    if (tests.has(row.file)) {
      continue;
    }

    return false;
  }

  return true;
}

export function specifierText(
  kind: string,
  name: string,
  fileId: string,
): string {
  if (kind === "reexport" && name === "*") {
    return moduleName(fileId);
  }

  return name;
}

function moduleName(fileId: string): string {
  const slash = fileId.lastIndexOf("/");
  const file = slash >= 0 ? fileId.slice(slash + 1) : fileId;
  const dot = file.lastIndexOf(".");
  const base = dot > 0 ? file.slice(0, dot) : file;

  if (base !== "index" || slash <= 0) {
    return base;
  }

  const parent = fileId.slice(0, slash);
  const parentSlash = parent.lastIndexOf("/");

  if (parentSlash < 0) {
    return parent;
  }

  return parent.slice(parentSlash + 1);
}

function spansByFile(rows: readonly ChainRow[]): Map<string, DeclSpan[]> {
  const spans = new Map<string, DeclSpan[]>();

  for (const row of rows) {
    if (row.role !== "decl") {
      continue;
    }

    if (row.lineStart === null || row.lineEnd === null) {
      continue;
    }

    if (!Number.isFinite(row.lineStart) || !Number.isFinite(row.lineEnd)) {
      continue;
    }

    const key = fileKey(row.repo, row.file);
    const list = spans.get(key) ?? [];

    list.push({
      symbol: row.symbol,
      lineStart: row.lineStart,
      lineEnd: row.lineEnd,
    });

    spans.set(key, list);
  }

  for (const list of spans.values()) {
    list.sort(compareSpan);
  }

  return spans;
}

function compareSpan(left: DeclSpan, right: DeclSpan): number {
  if (left.lineStart !== right.lineStart) {
    return left.lineStart - right.lineStart;
  }

  const leftSpan = left.lineEnd - left.lineStart;
  const rightSpan = right.lineEnd - right.lineStart;

  if (leftSpan !== rightSpan) {
    return leftSpan - rightSpan;
  }

  if (left.symbol === right.symbol) {
    return 0;
  }

  return left.symbol < right.symbol ? -1 : 1;
}

function narrower(decl: DeclSpan, best: DeclSpan): boolean {
  const span = decl.lineEnd - decl.lineStart;
  const bestSpan = best.lineEnd - best.lineStart;

  if (span !== bestSpan) {
    return span < bestSpan;
  }

  return decl.symbol < best.symbol;
}

function countInSpans(
  decls: readonly DeclSpan[],
  lines: readonly number[],
  symbol: string,
): number {
  const events: SpanEvent[] = [];

  for (const decl of decls) {
    events.push({ at: decl.lineStart, order: 0, span: decl });
    events.push({ at: decl.lineEnd, order: 2, span: decl });
  }

  for (const line of lines) {
    events.push({ at: line, order: 1, span: null });
  }

  events.sort((left, right) => {
    if (left.at !== right.at) {
      return left.at - right.at;
    }

    return left.order - right.order;
  });

  const active: DeclSpan[] = [];
  let best: DeclSpan | null = null;
  let dirty = true;
  let count = 0;

  for (const event of events) {
    if (event.order === 0 && event.span !== null) {
      active.push(event.span);
      dirty = true;

      continue;
    }

    if (event.order === 2 && event.span !== null) {
      const index = active.indexOf(event.span);

      if (index >= 0) {
        active.splice(index, 1);
        dirty = true;
      }

      continue;
    }

    if (dirty) {
      best = null;

      for (const decl of active) {
        if (best === null || narrower(decl, best)) {
          best = decl;
        }
      }

      dirty = false;
    }

    if (best !== null && best.symbol === symbol) {
      count += 1;
    }
  }

  return count;
}
