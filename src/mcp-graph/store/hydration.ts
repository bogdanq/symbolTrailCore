/** Пакетная загрузка привязок для выбранных файлов. */
import type { Fact } from "../../code-index/fact-graph";
import { sqlBindingDeclarations } from "../../sqlite/store";
import { asIndex } from "../load";
import type { GraphData, QuerySource } from "../types";
import { addressGraphReader, type FileAddress } from "./addresses";
import { factsOf } from "./facts";
import { fileReads } from "./read-context";

export { prefetchDeclarations } from "./hydration/declarations";

export function prefetchBindingFiles(
  src: QuerySource,
  targets: readonly FileAddress[],
): void {
  const index = asIndex(src);
  const graphOf = addressGraphReader(src);

  if (!index.db) return;

  const pending = new Map<string, { graph: GraphData; file: string }>();

  for (const target of targets) {
    const graph = graphOf(target);

    if (!graph?.sql) continue;

    const cache = fileReads(graph, "bindings");

    if (!cache || cache.has(target.file)) continue;

    cache.set(target.file, []);

    pending.set(JSON.stringify([graph.sql.repo, target.file]), {
      graph,
      file: target.file,
    });
  }

  const rows = sqlBindingDeclarations(
    index.db,
    [...pending.values()].map(({ graph, file }) => ({
      repo: graph.sql!.repo,
      file,
    })),
  );

  for (const row of rows) {
    const selected = pending.get(JSON.stringify([row.repo, row.file]));

    if (selected)
      fileReads(selected.graph, "bindings")!.get(row.file)!.push(row.fact);
  }
}

export function bindingDeclarationsOf(graph: GraphData, file: string): Fact[] {
  const cache = fileReads(graph, "bindings");
  const existing = cache?.get(file);

  if (existing) return existing;

  const declarations = factsOf(graph, file).filter(
    (fact) =>
      fact.role === "decl" &&
      (fact.declKind === "variable" || fact.declKind === "parameter"),
  );

  cache?.set(file, declarations);

  return declarations;
}
