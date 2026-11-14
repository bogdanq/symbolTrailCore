/** Совместимые позиционные входы; внутренняя сборка передаёт описание ребра целиком. */
import type { EdgeKind, ImportRange, Node } from "./types.ts";
import { addIncomingEdge, addOutgoingEdge } from "./edges/add.ts";
import type { EdgeIndexes } from "./edges/indexes.ts";

export { EdgeIndexes } from "./edges/indexes.ts";
export { mergeNameLine, mergeSpecifiers } from "./edges/specifiers.ts";

export function addImport(
  node: Node,
  to: string,
  kind: EdgeKind,
  specifiers: string[],
  line?: number,
  nameLine?: Record<string, number>,
  repo?: string,
  indexes?: EdgeIndexes,
  sideEffect?: true,
  importRange?: ImportRange,
): void {
  addOutgoingEdge(
    node,
    {
      file: to,
      kind,
      specifiers,
      line,
      nameLine,
      repo,
      sideEffect,
      importRange,
    },
    indexes,
  );
}

export function createImportedByEdges(
  node: Node,
  from: string,
  kind: EdgeKind,
  specifiers: string[],
  line?: number,
  nameLine?: Record<string, number>,
  repo?: string,
  indexes?: EdgeIndexes,
  sideEffect?: true,
  importRange?: ImportRange,
): void {
  addIncomingEdge(
    node,
    {
      file: from,
      kind,
      specifiers,
      line,
      nameLine,
      repo,
      sideEffect,
      importRange,
    },
    indexes,
  );
}
