/** Сбор неиспользуемых объявлений из карт или SQL без подготовки ответа. */
import { asIndex } from "../../../load";
import { unusedCatalog as sqlUnusedCatalog, usesSql } from "../../../store";
import type { GraphData, QuerySource, SearchHit } from "../../../types";
import { factsOf, hitFromFact, isTestFile, usageCounts } from "../../shared";
import { usedBySites } from "../used-by";
import { unusedDeclarationFilter } from "./declarations";

type UnusedCatalog = {
  hits: SearchHit[];
  counts: { prod: number; test: number };
};

/** Тестовые использования не исключают prod-кандидатов; мёртвые test-decl входят только в счётчик. */
function unusedCatalogHitsMaps(
  src: QuerySource,
  fileIds: string[],
  graph: GraphData,
): { hits: SearchHit[]; counts: { prod: number; test: number } } {
  const hits: SearchHit[] = [];
  let prod = 0;
  let test = 0;

  for (const fileId of fileIds) {
    const inTestFile = isTestFile(graph, fileId);
    const facts = factsOf(graph, fileId);
    const isCandidate = unusedDeclarationFilter(facts);

    for (const fact of facts) {
      if (!isCandidate(fact)) continue;

      const sites = usedBySites(src, {
        file: fileId,
        name: fact.name,
        symbol: fact.symbol,
        repo: graph.repo,
      });

      const split = usageCounts(src, sites);

      const unused = inTestFile
        ? split.prod === 0 && split.test === 0
        : split.prod === 0;

      if (!unused) continue;

      if (inTestFile) {
        test += 1;

        continue;
      }

      prod += 1;

      hits.push(
        hitFromFact(
          fileId,
          fact,
          graph.repo,
        ),
      );
    }
  }

  return { hits, counts: { prod, test } };
}

function unusedCatalogHits(
  src: QuerySource,
  fileIds: string[],
  graph: GraphData,
): { hits: SearchHit[]; counts: { prod: number; test: number } } {
  if (usesSql(graph) && asIndex(src).db) {
    return sqlUnusedCatalog(
      graph,
      fileIds,
      false,
    );
  }

  return unusedCatalogHitsMaps(
    src,
    fileIds,
    graph,
  );
}

export function collectUnusedCatalog(
  src: QuerySource,
  files: { id: string; graph: GraphData }[],
): UnusedCatalog {
  const hits: SearchHit[] = [];
  const counts = { prod: 0, test: 0 };
  const byGraph = new Map<GraphData, string[]>();

  for (const { id, graph } of files) {
    const list = byGraph.get(graph) ?? [];
    list.push(id);
    byGraph.set(graph, list);
  }

  for (const [graph, ids] of byGraph) {
    const part = unusedCatalogHits(
      src,
      ids,
      graph,
    );

    hits.push(...part.hits);
    counts.prod += part.counts.prod;
    counts.test += part.counts.test;
  }

  hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  return { hits, counts };
}
