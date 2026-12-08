/** Одна печать мест для входящих и исходящих связей. */
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { FactPoint, FactSite, QuerySource } from "../../../types.ts";
import {
  calleeText,
  formatLoc,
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
import { declarationColumn } from "../shared/column.ts";
import { libSourceText, siteGroupKey } from "../shared/lines.ts";
import { freshCardSnippet } from "../shared/snippet.ts";
import { indexedDeclaration } from "../shared/source.ts";
import { byFileRank, contextFileUsage, fileRank } from "./selection.ts";

type View = "incoming" | "possible incoming" | "outgoing";

function address(
  src: QuerySource,
  target: { file: string; symbol?: string; repo?: string },
  ownRepo: string | undefined,
): string {
  const { file, symbol, repo } = target;
  const suffix = repo && repo !== ownRepo ? ` repo ${repo}` : "";

  const row =
    symbol && indexedDeclaration(src, { file, symbol, repo: repo ?? ownRepo });

  if (row) {
    const column = declarationColumn(src, row);
    const start = row.fact.name_start ?? row.fact.span_start;
    const offset = column == null && start != null ? `@${start}` : "";

    return `${row.fact.name} ${formatLoc(
      row.file,
      row.fact.line,
      column,
    )}${offset}${suffix}`;
  }

  const location =
    !symbol || symbol.startsWith(`${file}/`)
      ? (symbol ?? file)
      : `${file}:${symbol}`;

  return `${location}${suffix}`;
}

function placeDetails(
  src: QuerySource,
  site: FactSite,
  of: FactPoint,
  view: View,
): string {
  const { args, binding, jsxAttr, likely, origin, targetCandidates } = site;

  const shared =
    "contextDirection" in site &&
    (site.contextDirection === "both" ||
      site.contextDirection === "possible-outgoing");

  const parts: string[] = [];

  if (args?.length) parts.push(`args ${oneLine(args.join(", "))}`);

  if (origin && (view === "outgoing" || shared))
    parts.push(
      `→ ${address(
        src,
        origin,
        site.repo,
      )}`,
    );

  else if (
    origin?.symbol &&
    (origin.file !== of.file ||
      origin.symbol !== of.symbol ||
      (origin.repo ?? site.repo) !== of.repo)
  )
    parts.push(
      `via ${address(
        src,
        origin,
        site.repo,
      )}`,
    );

  const library = libSourceText(site);

  if (library) parts.push(library);

  if (
    binding &&
    (binding.file !== origin?.file ||
      binding.symbol !== origin.symbol ||
      (binding.repo ?? site.repo) !== (origin.repo ?? site.repo))
  )
    parts.push(
      `binding ${address(
        src,
        binding,
        site.repo,
      )}`,
    );

  if (view === "possible incoming" && targetCandidates)
    parts.push(
      `${targetCandidates.reason}${targetCandidates.complete ? "" : " · partial"}`,
    );

  else if (targetCandidates)
    parts.push(`possible targets ${targetCandidates.targets.length}`);

  else if (view === "outgoing" && !origin && !library && !binding)
    parts.push("unresolved");

  if (likely) parts.push(`likely ${likely}`);

  if (jsxAttr) parts.push(`JSX ${oneLine(jsxAttr)}`);

  if (shared) parts.push("also outgoing");

  return parts.join(" · ");
}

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

        if (site.role === "call") testCalls++;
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
