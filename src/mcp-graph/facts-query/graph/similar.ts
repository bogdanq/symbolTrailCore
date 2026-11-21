/** Выбор источника похожих точек вне основного списка мест. */
import { asIndex } from "../../load";
import type {
  FactsEnvelope,
  GraphData,
  FactsQuery,
  QuerySource,
} from "../../types";
import { similarFromMaps } from "./similar/maps";
import { similarFromSql } from "./similar/sql";

export function attachSimilar(
  src: QuerySource,
  graph: GraphData,
  q: FactsQuery,
  env: FactsEnvelope,
): FactsEnvelope {
  if (!q.include?.includes("similar")) return env;

  if (!env.of) return env;

  const index = asIndex(src);

  if (index.dbPath)
    return similarFromSql(
      src,
      graph,
      q,
      env,
    );

  return similarFromMaps(
    graph,
    q,
    env,
  );
}
