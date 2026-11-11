/** Индексные кандидаты выбранного пути не зависят от страницы и сниппетов. */
import {
  prefetchDeclarations,
  candidateUsageCounts,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { DeclRow, QuerySource, SearchHit } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { collectUnusedCatalog } from "../../sites/unused/model.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { indexedDeclaration } from "../shared/source.ts";
import { deadFiles } from "./scope.ts";

const CATALOG_PRIORITY = {
  callable: 0,
  module: 1,
  local: 2,
  parameter: 3,
} as const;

export type DeadArgs = {
  src: string;
  repo?: string;
  more?: string;
};

type Counts = { prod: number; test: number };
type DeadResult = DeadModel | { error: string };

export type DeadModel = {
  rows: SearchHit[];
  counts: Counts;
  uncertain: number;
};

function catalogPriority(fact: DeclRow["fact"] | undefined): number {
  if (
    fact?.declKind === "function" ||
    fact?.declKind === "class" ||
    fact?.declKind === "method"
  )
    return CATALOG_PRIORITY.callable;

  if (fact?.declKind === "parameter") return CATALOG_PRIORITY.parameter;

  if (
    (fact?.declKind === "variable" || fact?.declKind === "type") &&
    !fact.inFunction &&
    !fact.inClass &&
    !fact.parent
  )
    return CATALOG_PRIORITY.module;

  return CATALOG_PRIORITY.local;
}

/** Приоритет меняет только порядок объявлений внутри прежних файловых групп. */
function orderedCatalog(
  src: QuerySource,
  hits: readonly SearchHit[],
): SearchHit[] {
  const ordered = orderedPlaces(hits);
  const targets: DeclarationAddress[] = [];

  for (const hit of ordered) {
    if (hit.symbol)
      targets.push({ file: hit.file, symbol: hit.symbol, repo: hit.repo });
  }

  prefetchDeclarations(src, targets);

  const groups = new Map<string, { hit: SearchHit; priority: number }[]>();

  for (const hit of ordered) {
    const key = JSON.stringify([hit.repo, hit.file]);
    const group = groups.get(key) ?? [];

    const fact = hit.symbol
      ? indexedDeclaration(src, {
          file: hit.file,
          symbol: hit.symbol,
          repo: hit.repo,
        })?.fact
      : undefined;

    group.push({ hit, priority: catalogPriority(fact) });
    groups.set(key, group);
  }

  return [...groups.values()].flatMap((group) =>
    group
      .sort((left, right) => left.priority - right.priority)
      .map(({ hit }) => hit),
  );
}

export function loadDead(src: QuerySource, args: DeadArgs): DeadResult {
  const scope = deadFiles(src, args);

  if ("error" in scope) return scope;

  const env = cachedModel(
    src,
    "dead",
    { src: args.src, repo: args.repo },
    () =>
      collectUnusedCatalog(
        src,
        {},
        scope.files,
      ),
  );

  const rows = orderedCatalog(src, env.hits);

  const counts = candidateUsageCounts(
    src,
    rows.map((hit) => ({
      file: hit.file,
      symbol: hit.symbol ?? "",
      repo: hit.repo,
    })),
  );

  const marked = rows.map((hit, index) =>
    counts[index] ? { ...hit, possibleUsageCount: counts[index] } : hit,
  );

  return {
    rows: marked,
    uncertain: marked.filter((hit) => hit.possibleUsageCount).length,
    counts: env.counts,
  };
}
