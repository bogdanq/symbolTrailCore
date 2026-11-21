/** Индексные кандидаты выбранного пути не зависят от страницы и сниппетов. */
import { candidateUsageCounts } from "../../../store/index.ts";
import type { DeclRow, QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { collectDeadCatalog } from "./catalog.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { catalogDeclarations } from "./declarations.ts";
import { deadFiles } from "./scope.ts";
import { DEAD_KIND, type DeadHit } from "./types.ts";

const CATALOG_PRIORITY = {
  callable: 0,
  module: 1,
  local: 2,
  parameter: 3,
} as const;

const KIND_PRIORITY = { file: 0, export: 1, import: 2, decl: 3 } as const;

export type DeadArgs = {
  src: string;
  repo?: string;
  more?: string;
};

type Counts = { prod: number; test: number };
type DeadResult = DeadModel | { error: string };

export type DeadModel = {
  rows: DeadHit[];
  counts: Counts;
  uncertain: number;
  kinds: Record<DeadHit["role"], number>;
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
function orderedCatalog(src: QuerySource, hits: readonly DeadHit[]): DeadHit[] {
  const ordered = orderedPlaces(hits);
  const declarationOf = catalogDeclarations(src, ordered);

  const groups = new Map<string, { hit: DeadHit; priority: number }[]>();

  for (const hit of ordered) {
    const key = JSON.stringify([hit.repo, hit.file]);
    const group = groups.get(key) ?? [];

    const fact = declarationOf(hit)?.fact;

    group.push({
      hit,
      priority:
        KIND_PRIORITY[hit.role] +
        (hit.role === DEAD_KIND.declaration ? catalogPriority(fact) : 0),
    });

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
    () => collectDeadCatalog(src, scope.files),
  );

  const rows = orderedCatalog(src, env.rows);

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
    uncertain: marked.filter((hit) => hit.possibleUsageCount || hit.uncertainty)
      .length,
    counts: env.counts,
    kinds: env.kinds,
  };
}
