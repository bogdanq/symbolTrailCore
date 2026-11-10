/** SQL-выборка и пакетное чтение имён до сборки семантических точек. */
import { openIndexRead } from "../../../../sqlite/store";
import { rankChunksSql } from "../../../chunk-search";
import { prefetchSymbolNames, repoHome } from "../../../store";
import type {
  GraphData,
  LoadedIndex,
  ResolvePointsQuery,
  SearchEnvelope,
  SearchHit,
} from "../../../types";
import { emptyHits, graphsForRepo, wantTestSites } from "../../shared";
import { searchFileOk } from "../collect";
import { finishOrEmpty } from "../finish";
import { hitFromSemanticChunk, type SemanticSelection } from "./model";

function allowFiles(
  index: LoadedIndex,
  selection: SemanticSelection,
): { repo: string; file: string }[] {
  const { repo, filePattern, langPattern } = selection;

  const allow: { repo: string; file: string }[] = [];

  for (const graph of graphsForRepo(index, repo)) {
    const repoName = repoHome(index, graph);

    for (const fileId of Object.keys(graph.fileMap)) {
      if (
        !searchFileOk(
          graph,
          fileId,
          filePattern,
          langPattern,
        )
      )
        continue;

      allow.push({ repo: repoName, file: fileId });
    }
  }

  return allow;
}

function graphByRepo(index: LoadedIndex, repo: string): GraphData | undefined {
  if (index.graphs.length === 1 && !index.graphs[0]?.repo)
    return index.graphs[0];

  return index.graphs.find(
    (g) => (g.repo ?? "") === repo || g.sql?.repo === repo,
  );
}

export async function resolveSemanticSql(
  index: LoadedIndex,
  q: ResolvePointsQuery,
  selection: SemanticSelection,
): Promise<SearchEnvelope> {
  const allow = allowFiles(index, selection);

  if (allow.length === 0) return emptyHits("no-semantic");

  const owned = index.db;
  const db = owned ?? (index.dbPath ? openIndexRead(index.dbPath) : null);

  if (!db) return emptyHits("no-semantic");

  try {
    const ranked = await rankChunksSql(db, {
      phrase: selection.phrase,
      allow,
      includeTest: wantTestSites(q),
      limit: q.limit ?? 40,
    });

    if (ranked.length === 0) return emptyHits("no-semantic");

    const groups = new Map<string, { graph: GraphData; rows: typeof ranked }>();

    for (const row of ranked) {
      let group = groups.get(row.repo);

      if (!group) {
        const graph = graphByRepo(index, row.repo);

        if (!graph) continue;

        group = { graph, rows: [] };
        groups.set(row.repo, group);
      }

      group.rows.push(row);
    }

    for (const group of groups.values()) {
      prefetchSymbolNames(group.graph, group.rows);
    }

    const hits: SearchHit[] = [];

    for (const row of ranked) {
      const graph = groups.get(row.repo)?.graph;

      if (!graph) continue;

      hits.push(hitFromSemanticChunk(graph, row));
    }

    return finishOrEmpty(
      index,
      q,
      hits,
      "no-semantic",
    );
  }

  finally {
    if (!owned) db.close();
  }
}
