/** Индексные кандидаты и живость символа не зависят от страницы и текущих сниппетов. */
import { asIndex } from "../../../load.ts";
import {
  prefetchDeclarations,
  candidateUsageCounts,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type {
  DeclRow,
  FactPoint,
  FactSite,
  QuerySource,
  SearchHit,
} from "../../../types.ts";
import { candidateSites } from "../../graph/candidate-sites.ts";
import { graphQuery } from "../../graph/index.ts";
import { locatePoint } from "../../locate/index.ts";
import { cachedModel } from "../../model-cache.ts";
import { factsOf, graphForRow, usageCounts } from "../../shared.ts";
import { isUnusedSkipped } from "../../sites/unused.ts";
import { CARD_ALL, errorCard } from "../shared/index.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { indexedDeclaration } from "../shared/source.ts";

const CATALOG_PRIORITY = {
  callable: 0,
  module: 1,
  local: 2,
  parameter: 3,
} as const;

export type DeadArgs = {
  file?: string;
  symbol?: string;
  repo?: string;
  more?: string;
};

type Counts = { prod: number; test: number };
type DeadResult = DeadModel | { error: string } | { kind: "skipped" };

export type DeadModel =
  | {
      kind: "catalog";
      rows: SearchHit[];
      counts: Counts;
      uncertain: number;
    }
  | {
      kind: "symbol";
      rows: FactSite[];
      of: FactPoint;
      counts: Counts;
      declaration: DeclRow;
      possible: FactSite[];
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

function loadSymbol(
  src: QuerySource,
  args: DeadArgs & { file: string; symbol: string },
): DeadResult {
  const located = locatePoint(src, args);

  if ("error" in located)
    return {
      error: errorCard(located.error.error ?? "Нет точки", located.error.hits),
    };

  if (located.fact?.role !== "decl")
    return { error: `Объявление не найдено: ${args.symbol}` };

  const env = cachedModel(
    src,
    "dead",
    { file: args.file, symbol: args.symbol, repo: args.repo },
    () =>
      graphQuery(src, {
        file: args.file,
        symbol: args.symbol,
        repo: args.repo,
        view: "unused",
        include: ["test"],
        limit: CARD_ALL,
      }),
  );

  if (env.error) return { error: errorCard(env.error, env.hits) };

  if (!env.of) return { error: "Нет точки" };

  const counts = env.counts ?? usageCounts(src, env.sites);

  const possible = candidateSites(src, {
    kind: "indexed",
    file: located.fileId,
    symbol: located.fact.symbol,
    repo: located.repo,
  });

  if (
    counts.prod + counts.test === 0 &&
    possible.length === 0 &&
    env.sites.length === 0 &&
    isUnusedSkipped(
      located.fact,
      factsOf(
        graphForRow(asIndex(src), { file: located.fileId, repo: located.repo }),
        located.fileId,
      ),
    )
  )
    return { kind: "skipped" };

  return {
    kind: "symbol",
    rows: orderedPlaces(env.sites),
    of: env.of,
    counts,
    possible,
    declaration: {
      file: located.fileId,
      fact: located.fact,
      repo: located.repo,
    },
  };
}

export function loadDead(src: QuerySource, args: DeadArgs): DeadResult {
  if (args.symbol) {
    if (!args.file) return { error: "Укажи file и symbol" };

    return loadSymbol(src, { ...args, file: args.file, symbol: args.symbol });
  }

  const env = graphQuery(src, {
    file: args.file,
    repo: args.repo,
    view: "unused",
    limit: CARD_ALL,
  });

  if (env.error) return { error: errorCard(env.error, env.hits) };

  const rows = orderedCatalog(src, env.hits ?? []);

  const counts = candidateUsageCounts(
    src,
    rows.map((hit) => ({
      file: hit.file,
      symbol: hit.symbol ?? "",
      repo: hit.repo,
    })),
  );

  for (const [index, hit] of rows.entries()) {
    if (counts[index]) hit.possibleUsageCount = counts[index];
  }

  return {
    kind: "catalog",
    rows,
    uncertain: rows.filter((hit) => hit.possibleUsageCount).length,
    counts: env.counts ?? { prod: env.hits?.length ?? 0, test: 0 },
  };
}
