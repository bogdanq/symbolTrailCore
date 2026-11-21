/** Точки истории из всех выбранных снимков до общей фильтрации и пагинации. */
import { graphsForRepo } from "../../load.ts";
import {
  declFactBySymbol,
  prefetchDeclarations,
  shaPoints,
  issuePoints,
} from "../../store/index.ts";
import {
  searchHitKey,
  type GraphData,
  type LoadedIndex,
  type ResolvePointsQuery,
  type SearchHit,
} from "../../types.ts";
import { hitFromFact } from "../shared.ts";

type HistoryQuery = Pick<ResolvePointsQuery, "issue" | "sha" | "repo">;

function appendHistoryHits(
  hits: Map<string, SearchHit>,
  graph: GraphData,
  points: readonly { file: string; symbol: string }[],
): void {
  prefetchDeclarations(graph, points);

  for (const point of points) {
    const fact = declFactBySymbol(
      graph,
      point.file,
      point.symbol,
    );

    if (!fact) continue;

    const hit = hitFromFact(
      point.file,
      fact,
      graph.repo,
    );

    const key = searchHitKey(hit);

    if (!hits.has(key)) hits.set(key, hit);
  }
}

/** null — селектор истории не задан; пустой массив — совпадений нет. */
export function collectHistoryHits(
  index: LoadedIndex,
  query: HistoryQuery,
): SearchHit[] | null {
  const issueId = query.issue?.trim();
  const sha = query.sha?.trim() ?? "";

  if (!issueId && !sha) return null;

  const hits = new Map<string, SearchHit>();

  for (const graph of graphsForRepo(index, query.repo)) {
    const selected = issueId
      ? issuePoints(graph, issueId)
      : shaPoints(graph, sha);

    const points = new Map<string, { file: string; symbol: string }>();

    for (const point of selected) {
      points.set(JSON.stringify([point.file, point.symbol]), point);
    }

    appendHistoryHits(
      hits,
      graph,
      [...points.values()],
    );
  }

  return [...hits.values()];
}
