/** Одна печать мест для входящих и исходящих связей. */
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { FactPoint, FactSite, QuerySource } from "../../../types.ts";
import {
  calleeText,
  groupsByRepo,
  oneLine,
  parentLabel,
  positionOf,
  printSiteList,
  repoSectionLines,
  roleWord,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../shared/index.ts";
import { siteGroupKey } from "../shared/lines.ts";
import { freshCardSnippet } from "../shared/snippet.ts";
import { isDirectCall } from "../../graph/metric.ts";
import { placeDetails, type View } from "./place-details.ts";
import { byFileRank, contextFileUsage, fileRank } from "./selection.ts";

function placeOf(
  src: QuerySource,
  site: FactSite,
  of: FactPoint,
  view: View,
): SitePrint {
  const { line, column } = positionOf(src, site);
  const offset = site.name_start ?? site.call_start;

  return {
    file: site.file,
    repo: site.repo,
    line: line ?? "?",
    column,
    offset: column == null ? offset : undefined,
    role: roleWord(site),
    name: oneLine(site.role === "call" ? calleeText(site, false) : site.name),
    parent: parentLabel(
      src,
      site,
      view !== "outgoing",
    ),
    parentKey: site.parent,
    groupKey: JSON.stringify([siteGroupKey(site), site.origin]),
    mark: placeDetails(
      src,
      site,
      of,
      view,
    ),
    snippet: view !== "outgoing" ? freshCardSnippet(src, site) : undefined,
  };
}

function leaf(site: SitePrint, up?: ReadonlySet<HoistKey>): string {
  const parent = up?.has("parent") ? undefined : site.parent;

  const parts = [`${site.role} ${site.name}`, site.mark, parent].filter(
    Boolean,
  );

  return `${parts.join(" · ")}${site.snippet ? ` ${site.snippet}` : ""}`;
}

function printPlaces(rows: SitePrint[]): string[] {
  return printSiteList(rows, {
    hoist: ["parent"],
    repoHeader: false,
    pad: 0,
    collapseSame: true,
    fileLine: (file) => file,
    one: (site) => [`${siteLoc(site)} ${leaf(site)}`],
    leaf,
  });
}

export function contextPlaceLines(
  src: QuerySource,
  sites: readonly FactSite[],
  of: FactPoint,
  view: View,
): string[] {
  const addresses: DeclarationAddress[] = [];

  for (const site of sites) {
    if (site.parent)
      addresses.push({ file: site.file, repo: site.repo, symbol: site.parent });

    if (site.binding)
      addresses.push({ ...site.binding, repo: site.binding.repo ?? site.repo });

    if (site.origin?.symbol)
      addresses.push({
        file: site.origin.file,
        repo: site.origin.repo ?? site.repo,
        symbol: site.origin.symbol,
      });
  }

  prefetchDeclarations(src, addresses);

  const files = contextFileUsage(src, sites);

  const sections = groupsByRepo(sites).map(({ repo, items }) => {
    const production: SitePrint[] = [];
    const tests: SitePrint[] = [];
    let testCalls = 0;

    for (const site of items) {
      const row = placeOf(
        src,
        site,
        of,
        view,
      );

      if (byFileRank(files, site) === fileRank.test) {
        tests.push(row);

        if (isDirectCall(site)) testCalls++;
      }

      else production.push(row);
    }

    const lines = printPlaces(production);

    if (tests.length) {
      if (lines.length) lines.push("");

      lines.push(
        testCalls ? `test ${testCalls} call` : "test",
        ...printPlaces(tests).map((line) => (line ? ` ${line}` : "")),
      );
    }

    return { repo, lines };
  });

  return repoSectionLines(
    sections,
    true,
    of.repo,
  ).map((line) => (line ? ` ${line}` : ""));
}
