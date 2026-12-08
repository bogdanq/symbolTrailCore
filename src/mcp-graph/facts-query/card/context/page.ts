/** Выбор страницы связей и пакетная загрузка её объявлений. */
import { prefetchDeclarations } from "../../../store";
import type { FactSite, QuerySource } from "../../../types";
import type { ContextArgs } from "./args.ts";
import type { ContextModel } from "./model.ts";
import { selectOutgoingPage } from "./outgoing.ts";
import {
  byFileRank,
  fileRank,
  isPossible,
  showsIncoming,
  showsOutgoing,
} from "./selection.ts";
import {
  candidateMore,
  selectedCandidate,
} from "../shared/candidate-selection.ts";
import { categoryCoverage } from "./coverage.ts";
import { metricOfSites } from "../../graph/metric.ts";
import { repoFileKey } from "../shared/repo.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { incomingPageScope, contextPage } from "./scope.ts";

function prefetchPageDeclarations(
  src: QuerySource,
  places: readonly FactSite[],
  repo: string | undefined,
): void {
  const targets: { file: string; symbol: string; repo?: string }[] = [];

  for (const site of places) {
    if (site.parent) {
      targets.push({ file: site.file, symbol: site.parent, repo: site.repo });
    }

    if (site.binding) {
      targets.push({
        ...site.binding,
        repo: site.binding.repo ?? site.repo ?? repo,
      });
    }
  }

  prefetchDeclarations(src, targets);
}

function loadIncomingPage(
  src: QuerySource,
  args: ContextArgs,
  model: ContextModel,
) {
  const { file, all, key, openAll } = incomingPageScope(args, model);

  const sites = model.sites.filter(
    (site) => file == null || site.file === file,
  );

  const page = contextPage(
    src,
    args,
    sites,
    { all, key },
  );

  const places = page.sites;

  const possible = model.possible.filter(
    (site) => file == null || site.file === file,
  );

  page.notes.push(...model.notes);

  if (
    model.library &&
    file != null &&
    (sites.length < model.sites.length ||
      possible.length < model.possible.length)
  )
    page.notes.push(
      `open context(${JSON.stringify({ queries: [{ ...args, more: openAll }] })})`,
    );

  const tests = new Set(
    sites.filter((site) => byFileRank(model.files, site) === fileRank.test),
  );

  if (page.remaining)
    page.notes.push(
      categoryCoverage(
        sites,
        tests,
        page.start + places.length,
      ),
    );

  prefetchPageDeclarations(
    src,
    places,
    model.of.repo ?? args.repo,
  );

  return {
    ...incomingScopeSummary(
      src,
      model,
      sites,
    ),
    places,
    possible: page.start === 0 ? possible : [],
    possibleTotal: possible.length,
    summary: page.summary,
    notes: page.notes,
    tail: page.tail,
  };
}

function incomingScopeSummary(
  src: QuerySource,
  model: ContextModel,
  sites: readonly FactSite[],
) {
  if (!model.library)
    return {
      metric: model.metric,
      total: model.sites.length,
      files: model.files.size,
    };

  return {
    metric: metricOfSites(
      src,
      model.of,
      sites,
      [],
      null,
    ),
    total: sites.length,
    files: new Set(sites.map((site) => repoFileKey(site))).size,
  };
}

function loadBothPage(
  src: QuerySource,
  args: ContextArgs,
  model: ContextModel,
) {
  const candidate = selectedCandidate(args.more);
  const key = candidate && candidateMore(candidate);

  const page = contextPage(
    src,
    args,
    model.relations,
    { all: args.more === "all", key },
  );

  return {
    ...page,
    incoming: page.sites.filter(
      (site) => showsIncoming(site) && !isPossible(site),
    ),
    possible: page.sites.filter(isPossible),
    outgoing: page.sites.filter(showsOutgoing),
  };
}

type ContextPage = {
  incoming?: { total: number; files: number; sites: readonly FactSite[] };
  outgoing?: { total: number; sites: readonly FactSite[] };
  possible?: { total: number; sites: readonly FactSite[] };
  outgoingCandidates?: readonly FactSite[];
  metric: ContextModel["metric"];
  notes: readonly string[];
  summary: string;
  start: number;
  tail?: string;
};

export function loadContextPage(
  src: QuerySource,
  args: ContextArgs,
  model: ContextModel,
): ContextPage {
  if (args.direction === "outgoing") {
    const page = selectOutgoingPage(
      src,
      args,
      model,
    );

    return {
      outgoing: { total: page.total, sites: page.sites },
      outgoingCandidates: page.sites,
      metric: model.metric,
      notes: model.notes,
      summary: page.summary,
      start: page.start,
      tail: page.tail,
    };
  }

  if (args.direction === "both") {
    const page = loadBothPage(
      src,
      args,
      model,
    );

    return {
      incoming: {
        total: model.sites.length,
        files: model.files.size,
        sites: page.incoming,
      },
      outgoing: {
        total: model.calls.length,
        sites: orderedPlaces(
          page.outgoing.filter((site) => !showsIncoming(site)),
        ),
      },
      possible: { total: model.possible.length, sites: page.possible },
      outgoingCandidates: page.outgoing,
      metric: model.metric,
      notes: model.notes,
      summary: page.summary,
      start: page.start,
      tail: page.tail,
    };
  }

  const page = loadIncomingPage(
    src,
    args,
    model,
  );

  return {
    incoming: { total: page.total, files: page.files, sites: page.places },
    possible: { total: page.possibleTotal, sites: page.possible },
    metric: page.metric,
    notes: page.notes,
    summary: page.summary,
    start: 0,
    tail: page.tail,
  };
}
