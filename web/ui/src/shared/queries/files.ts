import { queryOptions } from "@tanstack/react-query";
import type { ApiError, Page } from "@/api/common/types";
import {
  fetchFileEdges,
  fetchFileTable,
  fetchFileRow,
} from "@/api/files/client";
import type {
  FileEdgeQuery,
  FileEdgeRow,
  FileTableRow,
  FileTableQuery,
  FileHead,
} from "@/api/files/types";

export function fileTableOptions(
  world: string,
  query: FileTableQuery,
  enabled = true,
) {
  return queryOptions<Page<FileTableRow>, ApiError | Error>({
    queryKey: [
      "slices",
      "file-table",
      world,
      query.page,
      query.pageSize,
      query.sort,
      query.dir,
      query.hideTest,
      query.repo,
      query.prefix,
    ],
    queryFn: () => fetchFileTable(world, query),
    enabled: world !== "" && enabled,
  });
}

export function fileRowOptions(
  world: string,
  repo: string,
  id: string,
  enabled = true,
) {
  return queryOptions<FileHead, ApiError | Error>({
    queryKey: ["slices", "file", world, repo, id],
    queryFn: () =>
      fetchFileRow(
        world,
        repo,
        id,
      ),
    enabled: world !== "" && repo !== "" && id !== "" && enabled,
  });
}

export function fileEdgesOptions(
  world: string,
  query: FileEdgeQuery,
  enabled = true,
) {
  return queryOptions<Page<FileEdgeRow>, ApiError | Error>({
    queryKey: [
      "slices",
      "file-edges",
      world,
      query.repo,
      query.file,
      query.direction,
      query.page,
      query.pageSize,
    ],
    queryFn: () => fetchFileEdges(world, query),
    enabled: world !== "" && query.repo !== "" && query.file !== "" && enabled,
  });
}
