/** Каталог неиспользуемых объявлений из SQL-индекса. */
import { sqlUnusedDecls } from "../../sqlite/store";
import type { GraphData, SearchHit } from "../types";

export function unusedCatalog(
  graph: GraphData,
  fileIds: string[],
  includeTestDecls: boolean,
): { hits: SearchHit[]; counts: { prod: number; test: number } } {
  if (graph.sql) {
    return sqlUnusedDecls(
      graph.sql.db,
      graph.sql.repo,
      fileIds,
      includeTestDecls,
      graph.repo,
    );
  }

  return { hits: [], counts: { prod: 0, test: 0 } };
}
