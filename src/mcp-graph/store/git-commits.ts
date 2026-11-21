/** Метаданные коммитов с пакетной загрузкой в кэш одного чтения. */
import { sqlCommit, sqlCommits } from "../../sqlite/store";
import type { GraphData } from "../types";
import { commitReads } from "./read-context";

export function prefetchCommits(
  graph: GraphData,
  shas: readonly string[],
): void {
  const cache = commitReads(graph);

  if (!graph.sql || !cache) return;

  const missing = [...new Set(shas)].filter((sha) => !cache.has(sha));

  const found = new Map(
    sqlCommits(graph.sql, missing).map(({ sha, ...commit }) => [sha, commit]),
  );

  for (const sha of missing) cache.set(sha, found.get(sha));
}

export function commitBySha(graph: GraphData, sha: string) {
  const cache = commitReads(graph);

  if (cache?.has(sha)) return cache.get(sha);

  const commit = graph.sql
    ? sqlCommit(graph.sql, sha)
    : graph.gitMap?.commits[sha];

  cache?.set(sha, commit);

  return commit;
}
