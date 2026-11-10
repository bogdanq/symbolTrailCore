/** Разрешение точки запроса и обработка ошибки до выполнения выборки. */
import type {
  FactPoint,
  FactsEnvelope,
  FactsQuery,
  QuerySource,
} from "../../types";
import { locatePoint, ofFromLocated, type Located } from "../locate";

export function withLocated(
  src: QuerySource,
  q: FactsQuery,
  run: (
    located: Extract<Located, { fileId: string }>,
    of: FactPoint,
  ) => FactsEnvelope,
): FactsEnvelope {
  const located = locatePoint(src, q);

  if ("error" in located) return located.error;

  return run(located, ofFromLocated(located));
}

export function resolveQuery(src: QuerySource, q: FactsQuery): FactsEnvelope {
  return withLocated(
    src,
    q,
    (_located, of) => ({ of, count: 1, sites: [] }),
  );
}
