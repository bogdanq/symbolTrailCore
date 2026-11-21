import { queryOptions } from "@tanstack/react-query";
import type { Page, ApiError } from "@/api/common/types";
import { fetchWorldCatalog, fetchWorldRow } from "@/api/worlds/client";
import type { WorldCatalogRow, WorldCatalogQuery } from "@/api/worlds/types";

export function worldCatalogOptions(query: WorldCatalogQuery) {
  return queryOptions<Page<WorldCatalogRow>, ApiError | Error>({
    queryKey: [
      "slices",
      "catalog",
      {
        page: query.page,
        pageSize: query.pageSize,
        sort: query.sort,
        dir: query.dir,
      },
    ],
    queryFn: () => fetchWorldCatalog(query),
  });
}

export function worldRowOptions(name: string) {
  return queryOptions<WorldCatalogRow, ApiError | Error>({
    queryKey: ["slices", "world", name],
    queryFn: () => fetchWorldRow(name),
    enabled: name !== "",
  });
}
