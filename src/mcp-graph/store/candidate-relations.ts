/** Возможные использования не входят в подтверждённые обратные связи. */
import {
  libTargetKey,
  matchLibCard,
  type LibCard,
} from "../../code-index/fact-graph";
import {
  sqlCandidateUsageCounts,
  sqlFactsByCandidate,
} from "../../sqlite/store";
import type { DeclarationAddress } from "./addresses";
import type { DeclRow, QuerySource } from "../types";
import { asIndex, mapFacts, publishRepo, repoHome } from "./context";

type CandidateLookup =
  | { kind: "indexed"; file: string; symbol: string; repo?: string }
  | { kind: "library"; card: LibCard };

export function factsByCandidate(
  src: QuerySource,
  target: CandidateLookup,
  sourceRepo?: string,
): DeclRow[] {
  const index = asIndex(src);
  const rows: DeclRow[] = [];

  for (const graph of index.graphs) {
    const home = repoHome(index, graph);

    if (sourceRepo != null && home !== sourceRepo) continue;

    if (graph.sql) {
      rows.push(
        ...sqlFactsByCandidate(
          graph.sql.db,
          target.kind === "indexed"
            ? { ...target, repo: target.repo ?? home }
            : target,
          [graph.sql.repo],
        ),
      );

      continue;
    }

    for (const row of mapFacts(graph)) {
      const matches = row.fact.targetCandidates?.targets.some((candidate) => {
        if (target.kind === "indexed")
          return (
            candidate.kind === "indexed" &&
            candidate.file === target.file &&
            candidate.symbol === target.symbol &&
            (candidate.repo ?? home) === (target.repo ?? home)
          );

        if (candidate.kind !== "library") return false;

        const card = matchLibCard(graph.libs ?? [], candidate.lib);

        return card != null && libTargetKey(card) === libTargetKey(target.card);
      });

      if (matches) rows.push(row);
    }
  }

  return publishRepo(index, rows);
}

/** Пакетный подсчёт для каталога dead не загружает все тела использований. */
export function candidateUsageCounts(
  src: QuerySource,
  targets: readonly DeclarationAddress[],
): number[] {
  const index = asIndex(src);
  const fallback = index.graphs[0] ? repoHome(index, index.graphs[0]) : "";

  const selected = targets.map((target) => ({
    ...target,
    repo: target.repo ?? fallback,
  }));

  const keyOf = (target: DeclarationAddress) =>
    JSON.stringify([target.repo, target.file, target.symbol]);

  const counts = new Map(selected.map((target) => [keyOf(target), 0]));

  if (targets.length === 0) return [];

  for (const graph of index.graphs) {
    if (graph.sql) {
      for (const row of sqlCandidateUsageCounts(
        graph.sql.db,
        selected,
        [graph.sql.repo],
      )) {
        const key = keyOf(row.target);
        counts.set(key, (counts.get(key) ?? 0) + row.count);
      }

      continue;
    }

    const home = repoHome(index, graph);

    for (const { fact } of mapFacts(graph)) {
      const found = new Set<string>();

      for (const candidate of fact.targetCandidates?.targets ?? []) {
        if (candidate.kind !== "indexed") continue;

        const key = keyOf({ ...candidate, repo: candidate.repo ?? home });

        if (counts.has(key)) found.add(key);
      }

      for (const key of found) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  return selected.map((target) => counts.get(keyOf(target)) ?? 0);
}
