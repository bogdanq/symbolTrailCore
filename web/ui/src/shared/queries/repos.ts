import { queryOptions } from "@tanstack/react-query";
import type { ApiError, Page } from "@/api/common/types";
import { fetchRepoTable, fetchRepoRow } from "@/api/repos/client";
import type {
  RepoSlice,
  RepoTableRow,
  RepoTableQuery,
} from "@/api/repos/types";

export function repoTableOptions(
  world: string,
  query: RepoTableQuery,
  enabled = true,
) {
  return queryOptions<Page<RepoTableRow>, ApiError | Error>({
    queryKey: [
      "slices",
      "repo-table",
      world,
      query.page,
      query.pageSize,
      query.sort,
      query.dir,
    ],
    queryFn: () => fetchRepoTable(world, query),
    enabled: world !== "" && enabled,
  });
}

export function repoRowOptions(world: string, name: string, enabled = true) {
  return queryOptions<RepoSlice, ApiError | Error>({
    queryKey: ["slices", "repo", world, name],
    queryFn: () => fetchRepoRow(world, name),
    enabled: world !== "" && name !== "" && enabled,
  });
}
