/** search_calls: записанные role call. Не search hits и не страница graph. */
import { asIndex } from "../../load";
import { resolveFileId } from "../../point";
import { factsByName } from "../../store";
import type { Fact } from "../../../code-index/fact-graph/index";
import {
  attachLib,
  attachSnippetsIndex,
  excludeSites,
  toCompactSites,
} from "../shared";
import {
  FACTS_CAP,
  factToSite,
  factsFail,
  type FactSite,
  type FactsEnvelope,
  type QuerySource,
  type SearchCallsQuery,
} from "../../types";

function argsCountOf(fact: Fact): number {
  return (fact.args ?? []).length;
}

function callMatches(fact: Fact, q: SearchCallsQuery): boolean {
  if (q.argsCount != null && argsCountOf(fact) !== q.argsCount) return false;

  if (q.object != null && fact.object !== q.object) return false;

  if (q.isNew != null && (fact.isNew === true) !== q.isNew) return false;

  return true;
}

function pageStart(cursor: number | undefined): number {
  if (cursor == null || !Number.isInteger(cursor) || cursor < 0) return 0;

  return cursor;
}

function summaryCalls(sites: FactSite[]): FactsEnvelope {
  const byFile = new Map<
    string,
    { file: string; count: number; calls: number }
  >();

  for (const site of sites) {
    let row = byFile.get(site.file);

    if (!row) {
      row = { file: site.file, count: 0, calls: 0 };
      byFile.set(site.file, row);
    }

    row.count += 1;
    row.calls += 1;
  }

  const rows = [...byFile.values()].sort((a, b) =>
    a.file < b.file ? -1 : a.file > b.file ? 1 : 0,
  );

  const total = sites.length;

  return { count: total, total, sites: [], byFile: rows };
}

function pageCalls(
  src: QuerySource,
  q: SearchCallsQuery,
  sites: FactSite[],
): FactsEnvelope {
  const visible = excludeSites(q.exclude, sites);
  const cap = q.limit ?? FACTS_CAP;
  const start = pageStart(q.cursor);
  const page = visible.slice(start, start + cap);
  const truncated = start + page.length < visible.length;

  attachSnippetsIndex(
    src,
    page,
    q.include,
  );

  attachLib(src, page);

  const shaped =
    q.format === "compact"
      ? (toCompactSites(page) as unknown as FactSite[])
      : page;

  return {
    count: page.length,
    sites: shaped,
    ...(truncated ? { truncated: true, cursor: start + page.length } : {}),
  };
}

export function searchCallsQuery(
  src: QuerySource,
  q: SearchCallsQuery,
): FactsEnvelope {
  const name = q.name?.trim();

  if (!name) return factsFail("Укажи name");

  const index = asIndex(src);
  const file = q.file?.trim() || undefined;
  const sites: FactSite[] = [];
  let fileResolved = !file;

  for (const graph of index.graphs) {
    const repoName = graph.repo ?? graph.sql?.repo;

    if (q.repo && repoName !== q.repo) continue;

    const fileId = file ? resolveFileId(graph.fileMap, file) : null;

    if (file && !fileId) continue;

    if (file) fileResolved = true;

    for (const row of factsByName(
      graph,
      name,
      fileId ?? undefined,
    )) {
      if (row.fact.role !== "call") continue;

      if (!callMatches(row.fact, q)) continue;

      sites.push(
        factToSite(
          row.file,
          row.fact,
          "call",
          row.repo ?? graph.repo,
        ),
      );
    }
  }

  if (file && !fileResolved) return factsFail("Нет такого file");

  if (q.format === "page" || q.format === "compact")
    return pageCalls(
      src,
      q,
      sites,
    );

  return summaryCalls(sites);
}
