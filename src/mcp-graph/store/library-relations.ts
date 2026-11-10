/** Обратные связи известного объявления объединяют его перегрузки. */
import {
  libTargetKey,
  matchLibCard,
  type LibCard,
} from "../../code-index/fact-graph";
import { sqlFactsByLibrary } from "../../sqlite/store";
import type { DeclRow, QuerySource } from "../types";
import { asIndex, mapFacts, publishRepo, repoHome } from "./context";

export function factsByLibrary(
  src: QuerySource,
  card: LibCard,
  repo?: string,
): DeclRow[] {
  const index = asIndex(src);
  const key = libTargetKey(card);
  const rows: DeclRow[] = [];

  for (const graph of index.graphs) {
    if (repo != null && repoHome(index, graph) !== repo) continue;

    if (graph.sql) {
      const related = sqlFactsByLibrary(
        graph.sql.db,
        card,
        [graph.sql.repo],
      );

      for (const row of related) rows.push(row);

      continue;
    }

    for (const row of mapFacts(graph)) {
      const fact = row.fact;

      if (
        !fact.lib ||
        fact.lib.pkg !== card.pkg ||
        fact.lib.name !== card.name ||
        (fact.role === "decl" && !fact.importBinding)
      )
        continue;

      const target = matchLibCard(graph.libs ?? [], fact.lib);

      if (target && libTargetKey(target) === key) rows.push(row);
    }
  }

  return publishRepo(index, rows);
}
