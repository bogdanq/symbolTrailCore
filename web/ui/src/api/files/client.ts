import { isFileEdgeRow, isFileEdgeName } from "@/api/files/edge-handlers";
import { isFileNameRow } from "@/api/files/name-handlers";
import { readPage, readItem, isCursorPage } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import type { Page, CursorPage } from "@/api/common/types";
import { queryUrl } from "@/api/common/url";
import { isFileTableRow, isFileHead } from "@/api/files/handlers";
import type {
  FileEdgeQuery,
  FileEdgeRow,
  FileEdgeName,
  FileTableQuery,
  FileTableRow,
  FileHead,
  FileNameRow,
} from "@/api/files/types";

export async function fetchFileNames(
  world: string,
  repo: string,
  file: string,
  page: number,
  pageSize: number,
): Promise<Page<FileNameRow>> {
  const params = new URLSearchParams({
    repo,
    file,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "file-names",
      params,
    ),
  );

  return readPage(body, isFileNameRow);
}

export async function fetchFileTable(
  world: string,
  query: FileTableQuery,
): Promise<Page<FileTableRow>> {
  const body = await getJson(fileTableUrl(world, query));

  return readPage(body, isFileTableRow);
}

function fileTableUrl(world: string, query: FileTableQuery): string {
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

  if (query.repo !== null && query.repo !== "") {
    params.set("repo", query.repo);
  }

  if (query.prefix !== "") {
    params.set("prefix", query.prefix);
  }

  return queryUrl(
    world,
    "files",
    params,
  );
}

export async function fetchFileRow(
  world: string,
  repo: string,
  id: string,
): Promise<FileHead> {
  const params = new URLSearchParams();
  params.set("repo", repo);
  params.set("id", id);

  const body = await getJson(
    queryUrl(
      world,
      "file",
      params,
    ),
  );

  return readItem(body, isFileHead);
}

export async function fetchFileEdges(
  world: string,
  query: FileEdgeQuery,
): Promise<Page<FileEdgeRow>> {
  const params = new URLSearchParams({
    repo: query.repo,
    file: query.file,
    direction: query.direction,
    page: String(query.page),
    pageSize: String(query.pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "file-edges",
      params,
    ),
  );

  return readPage(body, isFileEdgeRow);
}

export async function fetchFileEdgeNames(
  world: string,
  edgeId: number,
  cursor: string | null,
): Promise<CursorPage<FileEdgeName>> {
  const params = new URLSearchParams({ edgeId: String(edgeId) });

  if (cursor !== null) params.set("cursor", cursor);

  const body = await getJson(
    queryUrl(
      world,
      "file-edge-names",
      params,
    ),
  );

  return readItem(body, (value): value is CursorPage<FileEdgeName> =>
    isCursorPage(value, isFileEdgeName),
  );
}
