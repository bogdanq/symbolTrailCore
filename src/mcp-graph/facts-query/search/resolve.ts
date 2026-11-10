/** Выбор селектора поиска с общей областью чтения запроса. */
import { asIndex } from "../../load";
import { withQueryRead } from "../../store";
import type {
  QuerySource,
  ResolvePointsQuery,
  SearchEnvelope,
  SearchHit,
} from "../../types";
import { locatePoint } from "../locate";
import {
  emptyHits,
  factsOf,
  finishSearchHits,
  graphsForRepo,
  hitFromFact,
} from "../shared";
import { resolveFileId } from "../../point";
import { identColumn } from "../../snippet";
import { finishOrEmpty } from "./finish";
import { collectHistoryHits } from "./history.ts";
import { searchQuery } from "./query";
import { resolveSemanticQuery } from "./semantic";

function resolveAtLine(
  src: QuerySource,
  q: ResolvePointsQuery,
): SearchEnvelope {
  const candidates = candidateHitsAtCursor(src, q);

  if (candidates.length)
    return finishSearchHits(
      src,
      q,
      candidates,
    );

  const located = locatePoint(src, {
    file: q.file,
    line: q.line,
    column: q.column,
    repo: q.repo,
  });

  if ("error" in located) {
    return {
      hits: located.error.hits ?? [],
      count: located.error.hits?.length ?? 0,
      why: located.error.why,
      error: located.error.error,
    };
  }

  if (!located.fact && !located.importedFile) return emptyHits("no-name");

  return finishSearchHits(
    src,
    q,
    [
      hitFromFact(
        located.fileId,
        located.fact ?? { name: located.name, role: "file", line: 0 },
        located.repo,
      ),
    ],
  );
}

/** Шина Point: issue / sha / name / file+line / q. Не get_definition. Не вызывает graphQuery. */
export async function resolvePointsQuery(
  src: QuerySource,
  q: ResolvePointsQuery,
): Promise<SearchEnvelope> {
  return withQueryRead(() => resolvePoints(src, q));
}

async function resolvePoints(
  src: QuerySource,
  q: ResolvePointsQuery,
): Promise<SearchEnvelope> {
  const index = asIndex(src);

  const missing: SearchEnvelope = {
    hits: [],
    count: 0,
    error: "Укажи name, issue, sha, q или file+line",
  };

  if (index.graphs.length === 0) return missing;

  if (q.q !== undefined)
    return resolveSemanticQuery(
      src,
      q,
      q.q,
    );

  const fromGit = collectHistoryHits(index, q);

  if (fromGit !== null) {
    return finishOrEmpty(
      src,
      q,
      fromGit,
      "no-issue",
    );
  }

  const name = q.name?.trim();

  if (name) {
    return searchQuery(src, {
      name,
      file: q.file,
      include: q.include,
      limit: q.limit,
      cursor: q.cursor,
      repo: q.repo,
    });
  }

  if (q.file && q.line != null) return resolveAtLine(src, q);

  return missing;
}

/** Курсор кандидата выбирает использование прежде окружающего объявления. */
function candidateHitsAtCursor(
  src: QuerySource,
  query: ResolvePointsQuery,
): SearchHit[] {
  if (!query.file || query.line == null) return [];

  const hits: SearchHit[] = [];

  for (const graph of graphsForRepo(asIndex(src), query.repo)) {
    const file = resolveFileId(graph.fileMap, query.file);

    if (!file) continue;

    const facts = factsOf(graph, file);

    if (
      query.column == null &&
      facts.some((fact) => fact.role === "decl" && fact.line === query.line)
    )
      continue;

    for (const fact of facts) {
      if (
        fact.role === "decl" ||
        !fact.targetCandidates ||
        fact.line !== query.line
      )
        continue;

      if (query.column != null) {
        const column = identColumn(
          graph.fileMap[file]?.absPath ?? null,
          fact.name_start,
          fact.name,
          fact.line,
        );

        if (
          column == null ||
          query.column < column ||
          query.column >= column + fact.name.length
        )
          continue;
      }

      hits.push(
        hitFromFact(
          file,
          fact,
          graph.repo,
        ),
      );
    }
  }

  return hits;
}
