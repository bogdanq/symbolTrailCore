/** Объявления, чьи строки, тело или экспорт затронуты диффом. */
import type { Fact } from "../../../../code-index/fact-graph";
import type { GraphData } from "../../../types.ts";
import { declRangesOfFile } from "../../../store/index.ts";
import { isDeclDeleted } from "./decl.ts";
import { declarationsAcrossDeletions } from "./deleted-lines.ts";
import { changedLines, indexSide } from "./side.ts";
import { exportAt, exportedDecls, isOwner, ownerAt } from "./span.ts";
import type { Hunk } from "./model.ts";

export function changedDeclarations(
  graph: GraphData,
  file: string,
  hunks: Hunk[],
  decls: Fact[],
): Fact[] {
  const owners = decls.filter(isOwner).sort((a, b) => a.line - b.line);

  const exports = exportedDecls(
    graph,
    file,
    decls,
  );

  const side = indexSide(
    graph,
    file,
    hunks,
    decls,
  );

  const keyOf = (f: Fact) => f.symbol ?? `${file}#${f.name}:${f.line}`;

  const picked = new Map<string, Fact>();
  const ranges = declRangesOfFile(graph, file);

  const readRange = (symbol: string) => ranges.get(symbol);

  const readOwner = (line: number) =>
    ownerAt(
      graph,
      owners,
      line,
      readRange,
    );

  const readExport = (line: number) =>
    exportAt(
      graph,
      exports,
      line,
      readRange,
    );

  for (const line of changedLines(hunks, side)) {
    const owner = readOwner(line);
    const exported = readExport(line);

    if (owner) picked.set(keyOf(owner), owner);

    if (exported) picked.set(keyOf(exported), exported);
  }

  if (side === "new") {
    const declarations = declarationsAcrossDeletions(
      hunks,
      [readOwner, readExport],
      keyOf,
    );

    for (const fact of declarations) {
      picked.set(keyOf(fact), fact);
    }
  }

  for (const fact of owners) {
    if (isDeclDeleted(fact, hunks)) picked.set(keyOf(fact), fact);
  }

  for (const fact of exports) {
    if (isDeclDeleted(fact, hunks)) picked.set(keyOf(fact), fact);
  }

  return [...picked.values()];
}
