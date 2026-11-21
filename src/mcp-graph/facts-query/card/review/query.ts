import { queryCallers } from "../../graph/callers.ts";
import type { FactsEnvelope, FactsQuery, QuerySource } from "../../../types.ts";

/** Точка вызова графа. Тест подменяет, чтобы проверить один запрос на decl. */
export const reviewQuery: {
  graphQuery: (src: QuerySource, q: FactsQuery) => FactsEnvelope;
} = {
  graphQuery(src, query) {
    const result = queryCallers(src, query);

    if ("error" in result) return result.error;

    return { of: result.of, count: result.sites.length, sites: result.sites };
  },
};
