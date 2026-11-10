/** Полный индексный набор вызовов; порядок фиксируется до выбора страницы. */
import { graphQuery } from "../../graph/index.ts";
import { locatePoint } from "../../locate/index.ts";
import type {
  FactPoint,
  FactSite,
  FactsEnvelope,
  QuerySource,
} from "../../../types.ts";
import { CARD_ALL, errorCard } from "../shared/index.ts";
import { orderedPlaces } from "../shared/continuation.ts";

export type CalleesArgs = {
  file: string;
  symbol: string;
  line?: number;
  repo?: string;
  more?: string;
};

export type CalleesModel = {
  of: FactPoint;
  sites: FactSite[];
  metric?: FactsEnvelope["metric"];
};

export function loadCallees(
  src: QuerySource,
  args: CalleesArgs,
): { error: string } | CalleesModel {
  const located = locatePoint(src, {
    file: args.file,
    symbol: args.symbol,
    line: args.line,
    repo: args.repo,
  });

  if ("error" in located) {
    return {
      error: errorCard(located.error.error ?? "Нет точки", located.error.hits),
    };
  }

  const target = {
    file: located.fileId,
    symbol: located.fact?.symbol ?? args.symbol,
    line: located.fact?.line ?? args.line,
    repo: located.repo ?? args.repo,
  };

  const head = graphQuery(src, {
    ...target,
    format: "boundary",
  });

  if (head.error && !head.of) return { error: head.error };

  const of = head.of!;

  const body = graphQuery(src, {
    ...target,
    view: "depends",
    filter: "calls",
    limit: CARD_ALL,
  });

  const metric = graphQuery(src, {
    ...target,
    format: "metric",
  });

  return {
    of,
    sites: orderedPlaces(body.sites),
    ...(metric.metric ? { metric: metric.metric } : {}),
  };
}
