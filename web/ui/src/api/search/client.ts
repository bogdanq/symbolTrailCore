import { worldUrl } from "../common/url";
import type { SourceSlice } from "../source/types";
import { SOURCE_PAGE_SIZE } from "../source/types";
import { readSearchPage, readSearchSource, readSuggestions } from "./handlers";
import { getSearchJson } from "./request";
import type { SearchPage, SuggestResult } from "./types";

export async function fetchSearch(
  params: string,
  signal: AbortSignal,
): Promise<SearchPage> {
  const body = await getSearchJson(`/api/search?${params}`, signal);

  return readSearchPage(body);
}

export async function fetchSuggestions(
  params: string,
  signal: AbortSignal,
): Promise<SuggestResult> {
  const body = await getSearchJson(`/api/search/suggest?${params}`, signal);

  return readSuggestions(body);
}

export async function fetchSearchSource(
  world: string,
  repo: string,
  file: string,
  signal: AbortSignal,
  start = 1,
  count = SOURCE_PAGE_SIZE,
): Promise<SourceSlice> {
  const params = new URLSearchParams({
    repo,
    file,
    start: String(start),
    count: String(count),
  });

  const body = await getSearchJson(
    `${worldUrl(world, "source")}?${params}`,
    signal,
  );

  return readSearchSource(body);
}
