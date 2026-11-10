/** SQL-выборка похожих точек с пакетным чтением имён символов. */
import { openIndexRead } from "../../../../sqlite/store";
import { similarChunksSql } from "../../../chunk-search";
import { asIndex } from "../../../load";
import { prefetchSymbolNames } from "../../../store";
import {
  factSiteKey,
  type FactsEnvelope,
  type GraphData,
  type FactsQuery,
  type LoadedIndex,
  type QuerySource,
  type SimilarHit,
} from "../../../types";
import { nameForChunk, stampRepo, wantTestSites } from "../../shared";
import { SIMILAR_CAP, sitePointKeys } from "./sites";

function dbRepoName(index: LoadedIndex, graph: GraphData): string {
  if (graph.repo) return graph.repo;

  const roots = index.meta.roots;

  if (roots?.length === 1) return roots[0]!.name;

  const byPath = roots?.find((r) => r.path === graph.meta.root);

  return byPath?.name ?? "";
}

export function similarFromSql(
  src: QuerySource,
  graph: GraphData,
  q: FactsQuery,
  env: FactsEnvelope,
): FactsEnvelope {
  const index = asIndex(src);
  const dbPath = index.dbPath;

  if (!dbPath || !env.of) return env;

  const repo = dbRepoName(index, graph);

  if (!repo) return env;

  const occupied = sitePointKeys(env.sites);
  const exclude: { file: string; line: number }[] = [];

  for (const s of env.sites) {
    if (typeof s.file !== "string" || typeof s.line !== "number") continue;

    exclude.push({ file: s.file, line: s.line });
  }

  const owned = index.db;
  const db = owned ?? (dbPath ? openIndexRead(dbPath) : null);

  if (!db) return env;

  try {
    const rows = similarChunksSql(db, {
      repo,
      selfFile: env.of.file,
      selfSymbol: env.of.symbol,
      exclude,
      includeTest: wantTestSites(q),
      limit: SIMILAR_CAP,
    });

    prefetchSymbolNames(graph, rows);
    const ranked: SimilarHit[] = [];

    for (const row of rows) {
      const name = nameForChunk(graph, {
        file: row.file,
        line: row.line,
        span_start: 0,
        span_end: 0,
        text: row.text,
        ...(row.symbol != null ? { symbol: row.symbol } : {}),
      });

      const siteKey = factSiteKey({
        file: row.file,
        line: row.line,
        role: row.symbol ? "decl" : "file",
        name,
        repo: graph.repo,
      });

      if (occupied.has(siteKey)) continue;

      const hit: SimilarHit = { file: row.file, name, score: row.score };

      if (row.symbol) hit.symbol = row.symbol;

      stampRepo(hit, graph.repo);
      ranked.push(hit);
    }

    if (ranked.length) env.similar = ranked;

    return env;
  }

  finally {
    if (!owned) db.close();
  }
}
