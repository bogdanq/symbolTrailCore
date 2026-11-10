/** Выбор области и выполнение запроса каталога неиспользуемых объявлений. */
import { asIndex } from "../../load";
import {
  FACTS_CAP,
  factsFail,
  type FactsEnvelope,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import { cachedModel } from "../model-cache.ts";
import {
  graphsForRepo,
  queryCap,
  queryFileIds,
  wantTestSites,
} from "../shared";
import { collectUnusedCatalog } from "./unused/model";
import { finishUnusedCatalog } from "./unused/pages";

export { isUnusedSkipped } from "./unused/declarations";
export { finishUnusedSymbol } from "./unused/pages";

/** Без file — все снимки (или один, если задан repo). С file — queryFileIds. */
function catalogFiles(
  src: QuerySource,
  q: FactsQuery,
): { files: { id: string; graph: GraphData }[] } | { error: FactsEnvelope } {
  const index = asIndex(src);
  const graphs = graphsForRepo(index, q.repo);

  if (q.repo && graphs.length === 0)
    return { error: factsFail(`Репо не найден: ${q.repo}`) };

  if (q.file || q.files?.length) return queryFileIds(src, q);

  return {
    files: graphs.flatMap((graph) =>
      Object.keys(graph.fileMap)
        .sort()
        .map((id) => ({ id, graph })),
    ),
  };
}

function catalogCacheArgs(q: FactsQuery): {
  file?: string;
  files?: string[];
  repo?: string;
  test: boolean;
} {
  return {
    ...(q.file != null ? { file: q.file } : {}),
    ...(q.files?.length ? { files: q.files } : {}),
    ...(q.repo != null ? { repo: q.repo } : {}),
    test: wantTestSites(q),
  };
}

export function unusedCatalogQuery(
  src: QuerySource,
  q: FactsQuery,
): FactsEnvelope {
  const resolved = catalogFiles(src, q);

  if ("error" in resolved) return resolved.error;

  const cap = queryCap(q, FACTS_CAP);

  const model = cachedModel(
    src,
    "unused",
    catalogCacheArgs(q),
    () =>
      collectUnusedCatalog(
        src,
        q,
        resolved.files,
      ),
  );

  return finishUnusedCatalog(
    src,
    q,
    model.of,
    model.hits,
    model.counts,
    cap,
  );
}
