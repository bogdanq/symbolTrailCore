/** Один decl на строке / колонке / type+callable. Не usedBy. */
import type { GraphData } from "../../types";
import { identColumn, spanCoversLine } from "../../snippet";
import { type DeclRow, factsOf, isCallableDecl, stampRepo } from "../shared";

function pickDeclAtColumn(
  absPath: string | null,
  rows: DeclRow[],
  column: number,
): DeclRow | null {
  let best: { row: DeclRow; dist: number } | null = null;
  let tie = false;
  for (const row of rows) {
    const col = identColumn(absPath, row.fact.span_start, row.fact.name, row.fact.line);
    if (col == null) continue;
    const dist = Math.abs(col - column);
    if (!best || dist < best.dist) {
      best = { row, dist };
      tie = false;
    } else if (dist === best.dist) {
      tie = true;
    }
  }
  if (!best || tie) return null;
  return best.row;
}

/** На строке `type Foo` и `function Foo` — type, не function. */
function preferTypeOverCallable(rows: DeclRow[]): DeclRow | null {
  const type = rows.find((r) => r.fact.declKind === "type");
  if (!type) return null;
  const clash = rows.some(
    (r) => r.fact.name === type.fact.name && isCallableDecl(r.fact),
  );
  return clash ? type : null;
}

function declRows(graph: GraphData, fileId: string, facts: DeclRow["fact"][]): DeclRow[] {
  return facts.map((fact) => stampRepo({ file: fileId, fact }, graph.repo));
}

/**
 * Без `line`: один callable побеждает (`function Foo` над `type Foo`).
 * Несколько decl и ни одного callable (`{ x }` и `const { x }`) — нет победителя.
 */
export function ambiguousWithoutLine(rows: DeclRow[]): boolean {
  return rows.length > 1 && !rows.some((r) => isCallableDecl(r.fact));
}

/** Один decl / колонка / type+callable. Несколько без победителя — null (caller: первый или ambiguous). */
export function pickUniqueDecl(
  rows: DeclRow[],
  column?: number,
  absPath?: string | null,
): DeclRow | null {
  if (rows.length === 1) return rows[0] ?? null;
  if (rows.length < 2) return null;
  if (column != null) {
    const byColumn = pickDeclAtColumn(absPath ?? null, rows, column);
    if (byColumn) return byColumn;
  }
  return preferTypeOverCallable(rows);
}

export function preferDecl(
  rows: DeclRow[],
  line?: number,
  column?: number,
  absPath?: string | null,
): DeclRow | null {
  if (line != null) {
    const atLine = rows.filter((r) => r.fact.line === line);
    const picked = pickUniqueDecl(atLine, column, absPath);
    if (picked) return picked;
    if (atLine.length > 0) return atLine[0] ?? null;
  }
  return rows.find((r) => isCallableDecl(r.fact)) ?? rows[0] ?? null;
}

export function declsAtCursor(graph: GraphData, fileId: string, line: number): DeclRow[] {
  const decls = factsOf(graph, fileId).filter((f) => f.role === "decl");
  const exact = decls.filter((f) => f.line === line);
  if (exact.length > 0) return declRows(graph, fileId, exact);
  const absPath = graph.fileMap[fileId]?.absPath ?? null;
  return declRows(
    graph,
    fileId,
    decls.filter((f) => spanCoversLine(absPath, f.span_start, f.span_end, line)),
  );
}
