/** Заголовки и группировка dead сохраняют смысл счётчиков и адреса выбранных мест. */
import { asIndex } from "../../../load.ts";
import { absOf } from "../../../point.ts";
import { identColumn } from "../../../snippet.ts";
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { FactSite, QuerySource, SearchHit } from "../../../types.ts";
import { graphForRow, isTestFile } from "../../shared.ts";
import {
  columnOf,
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../shared/index.ts";
import { declarationEnd, indexedDeclaration } from "../shared/source.ts";
import { repoSectionLines } from "../shared/repo.ts";
import { usageSections } from "../shared/usage/index.ts";
import type { DeadContext } from "./context.ts";

export function printDeadCatalog(
  src: QuerySource,
  hits: SearchHit[],
  context: DeadContext,
): string[] {
  const targets: DeclarationAddress[] = [];

  for (const hit of hits) {
    if (hit.symbol) {
      targets.push({ file: hit.file, symbol: hit.symbol, repo: hit.repo });
    }
  }

  prefetchDeclarations(src, targets);

  const rows = hits.map((hit) =>
    catalogPlace(
      src,
      hit,
      context,
    ),
  );

  return printSiteList(rows, {
    hoist: ["role"],
    pad: 2,
    mergeSnippet: true,
    collapseSame: true,
    fileLine: (file) => file,
    one: (site) => [`${siteLoc(site)} ${site.single ?? ""}`.trimEnd()],
    leaf: (site, up: ReadonlySet<HoistKey>) => {
      const role = up.has("role") ? "" : `${site.role} `;
      const mark = site.mark ? ` ${site.mark}` : "";
      const snippet = site.snippet ? `  ${site.snippet}` : "";

      return `${role}${site.name}${mark}${snippet}`.trim();
    },
  });
}

function catalogPlace(
  src: QuerySource,
  hit: SearchHit,
  context: DeadContext,
): SitePrint {
  const declaration = hit.symbol
    ? indexedDeclaration(src, {
        file: hit.file,
        symbol: hit.symbol,
        repo: hit.repo,
      })
    : undefined;

  const column = declaration
    ? (identColumn(
        absOf(graphForRow(asIndex(src), hit).fileMap, hit.file),
        declaration.fact.span_start,
        hit.name,
        hit.line,
      ) ?? columnOf(src, hit))
    : columnOf(src, hit);

  const range =
    column == null &&
    declaration?.fact.span_start != null &&
    declaration.fact.span_end != null
      ? `@${declaration.fact.span_start}-${declaration.fact.span_end}`
      : undefined;

  const mark =
    [
      range,
      hit.possibleUsageCount
        ? `uncertain · possible ${hit.possibleUsageCount}`
        : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const snippet = context.snippet(hit)?.trim();

  return {
    repo: hit.repo,
    file: hit.file,
    line: hit.line,
    endLine: declaration && declarationEnd(src, declaration),
    column,
    occurrence: declaration?.fact.span_start,
    role: hit.role,
    name: hit.name,
    mark,
    snippet,
    single: `${hit.role} ${hit.name}${mark ? ` ${mark}` : ""}${snippet ? `  ${snippet}` : ""}`,
  };
}

export function printDeadUsages(
  src: QuerySource,
  symbol: string,
  sites: FactSite[],
  context: DeadContext,
  inheritedRepo?: string,
): string[] {
  const index = asIndex(src);
  const calls: FactSite[] = [];
  const others: FactSite[] = [];
  const tests: FactSite[] = [];
  let testCall = 0;

  for (const site of sites) {
    if (isTestFile(graphForRow(index, site), site.file)) {
      tests.push(site);

      if (site.role === "call") testCall++;
    }

    else if (site.role === "call") calls.push(site);

    else others.push(site);
  }

  return repoSectionLines(
    usageSections(
      src,
      { calls, others, tests },
      {
        symbol,
        fileCount: (_file, shown) => shown,
        testCall,
        context,
      },
    ),
    false,
    inheritedRepo,
  );
}
