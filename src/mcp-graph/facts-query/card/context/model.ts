/** Цель и отношения для всех представлений context. */
import type { FactSite, QuerySource } from "../../../types.ts";
import { returnTextOf } from "../../graph/boundary.ts";
import { queryCallers } from "../../graph/callers.ts";
import { metricOfSites } from "../../graph/metric.ts";
import { locatePoint, ofFromLocated } from "../../locate/index.ts";
import { cachedModel } from "../../model-cache.ts";
import { attachLib } from "../../shared.ts";
import { impactSites, parentSites } from "../../sites/index.ts";
import { selectedCandidate } from "../shared/candidate-selection.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { errorCard } from "../shared/index.ts";
import type { ContextArgs } from "./args.ts";
import {
  byFileRank,
  contextFileUsage,
  contextRelations,
  type ContextSite,
} from "./selection.ts";

type ContextTarget = Exclude<
  ReturnType<typeof queryCallers>,
  { error: unknown }
>;

/** Прямой исходящий запрос сохраняет точку вызова, выбранную по точному адресу запроса. */
function exactOutgoing(
  src: QuerySource,
  args: ContextArgs,
): ContextTarget | { error: string } {
  const initial = locatePoint(src, args);

  if ("error" in initial)
    return {
      error: errorCard(initial.error.error ?? "Нет точки", initial.error.hits),
    };

  if (!initial.fact) return { error: missingSymbol(args) };

  const query = {
    file: initial.fileId,
    symbol: initial.fact.symbol ?? args.symbol,
    line: initial.fact.line ?? args.line,
    repo: initial.repo ?? args.repo,
  };

  const located = locatePoint(src, query);

  if ("error" in located) return { error: located.error.error ?? "Нет точки" };

  const of = ofFromLocated(located);
  const returnText = of.signature && returnTextOf(of.signature);

  const body = of.symbol
    ? parentSites(
        src,
        of.symbol,
        of.repo ?? query.repo,
      )
    : [];

  const sites = impactSites(
    src,
    query,
    located,
  );

  return {
    of: returnText ? { ...of, returnText } : of,
    body,
    sites: [],
    possible: [],
    notes: [],
    metric: metricOfSites(
      src,
      of,
      sites,
      body,
    ),
  };
}

function missingSymbol(args: ContextArgs): string {
  return `no-symbol: ${JSON.stringify(args.symbol)} · ${JSON.stringify(args.file)}`;
}

function resolveContextTarget(
  src: QuerySource,
  args: ContextArgs,
  candidate: ReturnType<typeof selectedCandidate>,
  exact: boolean,
): ContextTarget | { error: string } {
  if (exact) return exactOutgoing(src, args);

  const result = queryCallers(
    src,
    {
      file: args.file,
      symbol: args.symbol,
      line: args.line,
      repo: args.repo,
      include: ["git", "issue", "similar"],
    },
    candidate,
  );

  if ("error" in result)
    return {
      error: errorCard(result.error.error ?? "Нет точки", result.error.hits),
    };

  if (args.symbol && result.of.role === "file")
    return { error: missingSymbol(args) };

  return result;
}

export type ContextModel = ContextTarget & {
  files: ReturnType<typeof contextFileUsage>;
  calls: FactSite[];
  relations: ContextSite[];
};

export function loadContextModel(src: QuerySource, args: ContextArgs) {
  const { file, symbol, line, repo, more } = args;
  const candidate = selectedCandidate(more);
  const direction = args.direction ?? "both";

  return cachedModel(
    src,
    "context-relations",
    {
      file,
      symbol,
      line,
      repo,
      direction,
      candidate: candidate && { ...candidate, scope: undefined },
    },
    () => {
      const target = resolveContextTarget(
        src,
        args,
        candidate,
        direction === "outgoing" && !candidate,
      );

      if ("error" in target) return target;

      return rankContext(
        src,
        target,
        direction,
      );
    },
  );
}

function rankContext(
  src: QuerySource,
  target: ContextTarget,
  direction: NonNullable<ContextArgs["direction"]>,
): ContextModel {
  if (direction !== "incoming") attachLib(src, target.body);

  const incoming = orderedPlaces(target.sites);
  const possible = orderedPlaces(target.possible);

  const calls =
    direction !== "incoming"
      ? orderedPlaces(target.body.filter((site) => site.role === "call"))
      : [];

  const files = contextFileUsage(
    src,
    direction === "outgoing" ? calls : incoming,
  );

  const sortByFile = (left: FactSite, right: FactSite) =>
    byFileRank(files, left) - byFileRank(files, right);

  const sites = incoming.sort(sortByFile);

  const relations =
    direction === "both"
      ? rankCombined(src, { of: target.of, sites, calls, possible })
      : [];

  return {
    ...target,
    sites,
    possible,
    files,
    calls: calls.sort(sortByFile),
    relations,
  };
}

function rankCombined(
  src: QuerySource,
  selection: Pick<ContextModel, "of" | "sites" | "calls" | "possible">,
): ContextSite[] {
  const files = contextFileUsage(
    src,
    [...selection.sites, ...selection.calls],
    selection.possible,
  );

  return contextRelations(selection).sort(
    (left, right) => byFileRank(files, left) - byFileRank(files, right),
  );
}
