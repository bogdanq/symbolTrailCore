/** Контекст запроса и адресация репозиториев. */
import type { DeclRow, GraphData, LoadedIndex, QuerySource } from "../types";

export function asIndex(src: QuerySource): LoadedIndex {
  if (Array.isArray((src as LoadedIndex).graphs)) return src as LoadedIndex;

  return { meta: (src as GraphData).meta, graphs: [src as GraphData] };
}

export function repoHome(index: LoadedIndex, graph: GraphData): string {
  if (graph.repo) return graph.repo;

  if (graph.sql) return graph.sql.repo;

  const roots = index.meta.roots;

  if (roots?.length === 1) return roots[0]!.name;

  const byPath = roots?.find((r) => r.path === graph.meta.root);

  return byPath?.name ?? "";
}

export function multiRepo(index: LoadedIndex): boolean {
  return (index.meta.roots?.length ?? index.graphs.length) >= 2;
}

export function publishRepo(index: LoadedIndex, rows: DeclRow[]): DeclRow[] {
  if (multiRepo(index)) return rows;

  for (const row of rows) delete row.repo;

  return rows;
}

/** Ленивый обход без промежуточного массива всех фактов. */
export function* mapFacts(
  graph: GraphData,
  fileId?: string,
): Generator<DeclRow> {
  const entries = fileId
    ? [[fileId, graph.factsMap[fileId]] as const]
    : Object.entries(graph.factsMap);

  for (const [file, group] of entries) {
    if (!group) continue;

    for (const fact of group.facts) {
      const row: DeclRow = { file, fact };

      if (graph.repo) row.repo = graph.repo;

      yield row;
    }
  }
}
