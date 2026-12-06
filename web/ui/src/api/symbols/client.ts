import { readItem, readPage, isCursorPage } from "@/api/common/pages";
import type { Page, CursorPage } from "@/api/common/types";
import { getJson } from "@/api/common/request";
import { queryUrl } from "@/api/common/url";
import {
  isSymbolCommit,
  isSymbolSimilar,
  isSymbolPlace,
  isSymbolPlaceRoleCounts,
} from "@/api/symbols/handlers";
import type {
  SymbolCommit,
  SimilarPage,
  SymbolPlacesPage,
} from "@/api/symbols/types";
import { isObject, readKey, requiredBoolean } from "@/api/common/handlers";

export async function fetchSimilar(
  world: string,
  repo: string,
  file: string,
  symbol: string,
  page: number,
  pageSize: number,
): Promise<SimilarPage> {
  const params = new URLSearchParams({
    repo,
    file,
    symbol,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "symbol-similar",
      params,
    ),
  );

  const parsed = readPage(body, isSymbolSimilar);

  if (!isObject(body) || !requiredBoolean(body, "hasVector"))
    throw new Error("срез не разобран");

  return { ...parsed, hasVector: Reflect.get(body, "hasVector") === true };
}

export async function fetchCommits(
  world: string,
  repo: string,
  file: string,
  symbol: string,
  page: number,
  pageSize: number,
): Promise<Page<SymbolCommit>> {
  const params = new URLSearchParams({
    repo,
    file,
    symbol,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "symbol-commits",
      params,
    ),
  );

  return readPage(body, isSymbolCommit);
}

export async function fetchCommitIssues(
  world: string,
  repo: string,
  sha: string,
  cursor: string,
): Promise<CursorPage<string>> {
  const params = new URLSearchParams({ repo, sha, cursor });

  const body = await getJson(
    queryUrl(
      world,
      "commit-issues",
      params,
    ),
  );

  return readItem(body, (value): value is CursorPage<string> =>
    isCursorPage(value, (item): item is string => typeof item === "string"),
  );
}

export async function fetchPlaces(
  world: string,
  repo: string,
  file: string,
  symbol: string,
  page: number,
  pageSize: number,
): Promise<SymbolPlacesPage> {
  const params = new URLSearchParams({
    repo,
    file,
    symbol,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "symbol-places",
      params,
    ),
  );

  const parsed = readPage(body, isSymbolPlace);

  const roleCounts = readItem(
    readKey(parsed, "roleCounts"),
    isSymbolPlaceRoleCounts,
  );

  return { ...parsed, roleCounts };
}
