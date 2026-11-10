import { readList, readPage, readItem } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import type { Page } from "@/api/common/types";
import { worldUrl, queryUrl } from "@/api/common/url";
import { isRepoSlice, isRepoTableRow } from "@/api/repos/handlers";
import type {
  RepoSlice,
  RepoTableQuery,
  RepoTableRow,
} from "@/api/repos/types";

export async function fetchRepoSlices(world: string): Promise<RepoSlice[]> {
  const body = await getJson(worldUrl(world, "repos"));

  return readList(body, isRepoSlice);
}

export async function fetchRepoTable(
  world: string,
  query: RepoTableQuery,
): Promise<Page<RepoTableRow>> {
  const body = await getJson(repoTableUrl(world, query));

  return readPage(body, isRepoTableRow);
}

function repoTableUrl(world: string, query: RepoTableQuery): string {
  const params = new URLSearchParams();

  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  params.set("dir", query.dir);

  if (query.sort !== null) {
    params.set("sort", query.sort);
  }

  return queryUrl(
    world,
    "repos",
    params,
  );
}

export async function fetchRepoRow(
  world: string,
  name: string,
): Promise<RepoSlice> {
  const params = new URLSearchParams();
  params.set("name", name);

  const body = await getJson(
    queryUrl(
      world,
      "repo",
      params,
    ),
  );

  return readItem(body, isRepoSlice);
}
