/** Выбор страницы callers и пакетная загрузка её объявлений. */
import { prefetchDeclarations } from "../../../store";
import type { FactSite, QuerySource } from "../../../types";
import { limitOf } from "../shared/index.ts";
import type { CallersArgs } from "./args.ts";
import type { CallerModel } from "./model.ts";
import { selectCardPage } from "../shared/continuation.ts";
import { categoryCoverage } from "./coverage.ts";
import { metricOfSites } from "../../graph/metric.ts";
import { repoFileKey } from "../shared/repo.ts";
import { callerPageScope } from "./scope.ts";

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

export function loadCallerPage(
  src: QuerySource,
  args: CallersArgs,
  model: CallerModel,
) {
  const { file, opened, key, openAll } = callerPageScope(args, model);

  const sites = model.sites.filter(
    (site) => file == null || site.file === file,
  );

  const page = selectCardPage(
    src,
    "callers",
    args,
    sites,
    opened ? Infinity : limitOf(src, "CALLERS_LIST"),
    key,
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
      `open callers(${JSON.stringify({ queries: [{ ...args, more: openAll }] })})`,
    );

  if (page.remaining)
    page.notes.push(
      categoryCoverage(
        sites,
        model.tests,
        page.start + places.length,
      ),
    );

  prefetchPageDeclarations(
    src,
    places,
    model.of.repo ?? args.repo,
  );

  return {
    ...callerScopeSummary(
      src,
      model,
      sites,
    ),
    ...groupCallerPlaces(places, model.tests),
    places,
    possible: page.start === 0 ? possible : [],
    possibleTotal: possible.length,
    summary: page.summary,
    notes: page.notes,
    tail: page.tail,
  };
}

function groupCallerPlaces(
  places: readonly FactSite[],
  tests: ReadonlySet<FactSite>,
) {
  const placeCalls: FactSite[] = [];
  const placeOthers: FactSite[] = [];
  const placeTests: FactSite[] = [];

  for (const site of places) {
    if (tests.has(site)) placeTests.push(site);

    else if (site.role === "call") placeCalls.push(site);

    else placeOthers.push(site);
  }

  return { placeCalls, placeOthers, placeTests };
}

function callerScopeSummary(
  src: QuerySource,
  model: CallerModel,
  sites: readonly FactSite[],
) {
  if (!model.library)
    return { metric: model.metric, total: model.total, files: model.files };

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
