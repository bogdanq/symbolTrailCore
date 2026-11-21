/** Представление именованных результатов задачи, коммита и смыслового поиска. */
import type { QuerySource, SearchHit } from "../../../../types.ts";
import {
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../../shared/index.ts";
import { pointSite } from "./site.ts";
import { rememberSourceSnippet } from "../../../../source-delivery/snippets.ts";

function namedPlace(src: QuerySource, hit: SearchHit): SitePrint {
  const site = pointSite(src, hit);
  const snippet = hit.snippet?.trim();

  if (snippet && hit.line != null) {
    rememberSourceSnippet(
      src,
      hit,
      [{ line: hit.line, text: snippet }],
    );
  }

  return {
    ...site,
    groupKey: hit.symbol,
    parentKey: hit.symbol,
    ...(snippet ? { snippet } : {}),
    single: `${site.single}${snippet ? ` ${snippet}` : ""}`,
  };
}

function namedLeaf(site: SitePrint, up: ReadonlySet<HoistKey>): string {
  const snippet = site.snippet ? ` ${site.snippet}` : "";

  const mark = site.range ? ` ${site.range}` : "";
  const source = site.source ? ` ${site.source}` : "";

  if (up.has("role")) return `${site.name}${mark}${source}${snippet}`.trim();

  return `${site.role} ${site.name}${mark}${source}${snippet}`.trim();
}

/** Задача, коммит и смысл: имя символа остаётся на строке. */
export function printNamedHits(
  src: QuerySource,
  hits: SearchHit[],
  pad: 0 | 1,
): string[] {
  return printSiteList(
    hits.map((hit) => namedPlace(src, hit)),
    {
      hoist: ["role"],
      repoHeader: false,
      pad,
      mergeSnippet: true,
      collapseSame: true,
      fileLine: (file) => file,
      one: (site) => [`${siteLoc(site)} ${site.single ?? ""}`.trimEnd()],
      leaf: (site, up) => namedLeaf(site, up),
    },
  );
}
