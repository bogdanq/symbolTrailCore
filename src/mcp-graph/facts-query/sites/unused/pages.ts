/** Пагинация и представление каталога и использований объявления. */
import {
  factSiteKey,
  type FactPoint,
  type FactSite,
  type FactsEnvelope,
  type FactsQuery,
  type QuerySource,
  type SearchHit,
} from "../../../types";
import {
  attachSnippetsIndex,
  fileListFields,
  filterTestFiles,
  pageStart,
  usageCounts,
} from "../../shared";

export function finishUnusedCatalog(
  src: QuerySource,
  q: FactsQuery,
  of: FactPoint | undefined,
  raw: SearchHit[],
  counts: { prod: number; test: number },
  cap: number,
): FactsEnvelope {
  const start = pageStart(q.cursor);

  const sliced = raw.slice(start, start + cap).map((hit) => ({ ...hit }));

  const truncated = start + sliced.length < raw.length;

  attachSnippetsIndex(
    src,
    sliced,
    q.include,
  );

  return {
    ...(of ? { of } : {}),
    count: sliced.length,
    sites: [],
    counts,
    ...(q.countsOnly || sliced.length === 0 ? {} : { hits: sliced }),
    ...fileListFields(sliced, truncated),
    ...(truncated ? { cursor: start + sliced.length } : {}),
  };
}

function pageUniqueSites(
  sites: FactSite[],
  start: number,
  cap: number,
): { sites: FactSite[]; truncated: boolean } {
  const seen = new Set<string>();
  const page: FactSite[] = [];
  let skipped = 0;

  for (const site of sites) {
    const key = factSiteKey(site);

    if (seen.has(key)) continue;

    seen.add(key);

    if (skipped < start) {
      skipped += 1;
      continue;
    }

    if (page.length < cap) {
      page.push(site);
      continue;
    }

    return { sites: page, truncated: true };
  }

  return { sites: page, truncated: false };
}

export function finishUnusedSymbol(
  src: QuerySource,
  q: FactsQuery,
  of: FactPoint,
  raw: FactSite[],
  cap: number,
): FactsEnvelope {
  const counts = usageCounts(src, raw);
  const start = pageStart(q.cursor);

  const { sites, truncated } = pageUniqueSites(
    filterTestFiles(
      src,
      q,
      raw,
    ),
    start,
    cap,
  );

  attachSnippetsIndex(
    src,
    sites,
    q.include,
  );

  return {
    of,
    count: sites.length,
    sites: q.countsOnly ? [] : sites,
    counts,
    ...fileListFields(sites, truncated),
    ...(truncated ? { cursor: start + sites.length } : {}),
  };
}
