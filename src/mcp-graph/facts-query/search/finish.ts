/** Общая фильтрация и пагинация уже разрешённых поисковых точек. */
import { asIndex } from "../../load";
import type {
  QuerySource,
  ResolvePointsQuery,
  SearchEnvelope,
  SearchHit,
} from "../../types";
import { emptyHits, finishSearchHits, graphsForRepo } from "../shared";
import { searchFileOk } from "./collect";

export function finishOrEmpty(
  src: QuerySource,
  q: ResolvePointsQuery,
  hits: SearchHit[],
  reason: "no-issue" | "no-semantic" | "no-name",
): SearchEnvelope {
  const index = asIndex(src);

  const scoped = q.file
    ? hits.filter((hit) =>
        graphsForRepo(index, hit.repo ?? q.repo).some((graph) =>
          searchFileOk(
            graph,
            hit.file,
            q.file,
          ),
        ),
      )
    : hits;

  if (scoped.length === 0) return emptyHits(reason);

  return finishSearchHits(
    src,
    q,
    scoped,
  );
}
