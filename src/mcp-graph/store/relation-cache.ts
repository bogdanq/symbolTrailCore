/** Пакетное чтение связей в пределах одного запроса. */
import {
  sqlRelatedFacts,
  type FactTarget,
  type RelatedFacts,
} from "../../sqlite/store";
import type { QuerySource } from "../types";
import { asIndex, multiRepo, repoHome } from "./context";
import { relationReads } from "./read-context";

export type RelationTarget = { symbol?: string; repo?: string };

function resolveTarget(
  src: QuerySource,
  of: RelationTarget,
): FactTarget | undefined {
  if (!of.symbol) return undefined;

  const index = asIndex(src);

  const graph = of.repo
    ? index.graphs.find(
        (item) => item.repo === of.repo || item.sql?.repo === of.repo,
      )
    : index.graphs[0];

  if (!graph) return undefined;

  return { repo: of.repo ?? repoHome(index, graph), symbol: of.symbol };
}

export function prefetchRelations(
  src: QuerySource,
  targets: readonly RelationTarget[],
): void {
  const index = asIndex(src);
  const cache = relationReads(src);

  if (!index.db || !cache) return;

  const missing = new Map<string, FactTarget>();

  for (const target of targets) {
    const resolved = resolveTarget(src, target);

    if (!resolved) continue;

    const key = JSON.stringify([resolved.repo, resolved.symbol]);

    if (!cache.has(key)) missing.set(key, resolved);
  }

  for (const rows of sqlRelatedFacts(
    index.db,
    [...missing.values()],
    multiRepo(index),
  )) {
    cache.set(JSON.stringify([rows.target.repo, rows.target.symbol]), rows);
  }
}

export function cachedRelations(
  src: QuerySource,
  target: RelationTarget,
): RelatedFacts | undefined {
  const resolved = resolveTarget(src, target);

  if (!resolved) return undefined;

  prefetchRelations(src, [target]);

  return relationReads(src)?.get(
    JSON.stringify([resolved.repo, resolved.symbol]),
  );
}
