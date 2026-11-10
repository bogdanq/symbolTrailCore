import { readPage, readItem } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import type { Page } from "@/api/common/types";
import { isWorldCatalogRow } from "@/api/worlds/handlers";
import type { WorldCatalogQuery, WorldCatalogRow } from "@/api/worlds/types";
import type { WorldSummary, RepoCount } from "@/api/worlds/types";
import { isWorldSummary, isRepoCount } from "@/api/worlds/handlers";
import { queryUrl } from "@/api/common/url";

export async function fetchWorldSummary(
  world: string,
  kind: string,
  hidden: boolean,
): Promise<WorldSummary> {
  const params = new URLSearchParams({ kind, test: hidden ? "0" : "1" });

  return readItem(
    await getJson(
      queryUrl(
        world,
        "world-summary",
        params,
      ),
    ),
    isWorldSummary,
  );
}

export async function fetchWorldCounts(
  world: string,
  kind: string,
  hidden: boolean,
  page: number,
  pageSize: number,
): Promise<Page<RepoCount>> {
  const params = new URLSearchParams({
    kind,
    test: hidden ? "0" : "1",
    page: String(page),
    pageSize: String(pageSize),
  });

  return readPage(
    await getJson(
      queryUrl(
        world,
        "world-counts",
        params,
      ),
    ),
    isRepoCount,
  );
}

export async function fetchWorldCatalog(
  query: WorldCatalogQuery,
): Promise<Page<WorldCatalogRow>> {
  const body = await getJson(catalogUrl(query));

  return readPage(body, isWorldCatalogRow);
}

function catalogUrl(query: WorldCatalogQuery): string {
  const params = new URLSearchParams();

  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  params.set("dir", query.dir);

  if (query.sort !== null) {
    params.set("sort", query.sort);
  }

  return `/api/worlds?${params.toString()}`;
}

export async function fetchWorldRow(name: string): Promise<WorldCatalogRow> {
  const body = await getJson(`/api/worlds/${encodeURIComponent(name)}`);

  return readItem(body, isWorldCatalogRow);
}
