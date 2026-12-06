import { isChainRow } from "@/api/chain/handlers";
import type { ChainRow, DeclPageQuery, DeclHead } from "@/api/chain/types";
import { readList, readPage, readItem } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import type { Page } from "@/api/common/types";
import { queryUrl } from "@/api/common/url";

export async function fetchChainSlice(
  world: string,
  repo: string,
  range?: { file: string; start: number; end: number },
): Promise<ChainRow[]> {
  const params = new URLSearchParams();
  params.set("repo", repo);

  if (range) {
    params.set("file", range.file);
    params.set("start", String(range.start));
    params.set("end", String(range.end));
  }

  const body = await getJson(
    queryUrl(
      world,
      "chain",
      params,
    ),
  );

  return readList(body, isChainRow);
}

export async function fetchDeclPage(
  world: string,
  query: DeclPageQuery,
  signal?: AbortSignal,
): Promise<Page<ChainRow>> {
  const body = await getJson(declPageUrl(world, query), signal);

  return readPage(body, isChainRow);
}

function declPageUrl(world: string, query: DeclPageQuery): string {
  const params = new URLSearchParams();

  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  params.set("dir", query.dir);

  if (query.sort !== null) {
    params.set("sort", query.sort);
  }

  if (query.hideTest) {
    params.set("test", "0");
  }

  if (query.name !== "") {
    params.set("name", query.name);
  }

  return queryUrl(
    world,
    "decls",
    params,
  );
}

export async function fetchDeclHead(
  world: string,
  repo: string,
  file: string,
  symbol: string,
): Promise<DeclHead> {
  const params = new URLSearchParams();
  params.set("repo", repo);
  params.set("file", file);
  params.set("symbol", symbol);

  const body = await getJson(
    queryUrl(
      world,
      "decl",
      params,
    ),
  );

  return readItem(body, isChainRow);
}
