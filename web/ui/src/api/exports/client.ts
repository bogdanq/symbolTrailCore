import { getJson } from "../common/request";
import { queryUrl } from "../common/url";
import { readPage } from "../common/pages";
import type { Page } from "../common/types";
import { isFileExport, isExportRef } from "./handlers";
import type { FileExport, ExportRef } from "./types";

export async function fetchFileExports(
  world: string,
  repo: string,
  file: string,
  page: number,
  pageSize: number,
): Promise<Page<FileExport>> {
  const params = new URLSearchParams({
    repo,
    file,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "file-exports",
      params,
    ),
  );

  return readPage(body, isFileExport);
}

export async function fetchExportRefs(
  world: string,
  repo: string,
  file: string,
  name: string,
  page: number,
  pageSize: number,
): Promise<Page<ExportRef>> {
  const params = new URLSearchParams({
    repo,
    file,
    name,
    page: String(page),
    pageSize: String(pageSize),
  });

  const body = await getJson(
    queryUrl(
      world,
      "export-refs",
      params,
    ),
  );

  return readPage(body, isExportRef);
}
