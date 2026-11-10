import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useRemoteTable } from "@/shared/hooks/use-remote-table";
import { useTableParams } from "@/shared/hooks/use-table-params";
import { fileTableOptions } from "@/shared/queries/files";
import { DEFAULT_PAGE_SIZE } from "@/shared/utils/pagination";
import type { DirectoryTarget, RepoDirectoryDrawer } from "../types/directory";
import { unusedProdHref } from "../utils/address";
import { directoryHref } from "../utils/directory";
import { FILE_SORTS } from "../utils/file-query";

export function useDirectoryDrawer(
  world: string,
  directory: DirectoryTarget | null,
  enabled: boolean,
  onOpen: (id: string) => void,
  onClose: () => void,
): RepoDirectoryDrawer | null {
  const [search] = useSearchParams();

  const params = useTableParams({
    prefix: "directory",
    sorts: FILE_SORTS,
    defaultSort: "path",
  });

  const query = useQuery(
    fileTableOptions(
      world,
      {
        page: params.page,
        pageSize: DEFAULT_PAGE_SIZE,
        sort: params.sort,
        dir: params.dir,
        hideTest: search.get("test") === "0",
        repo: directory?.repo ?? null,
        prefix: directory?.path ?? "",
      },
      enabled && directory !== null,
    ),
  );

  const table = useRemoteTable(
    query,
    {
      sort: { id: params.sort, dir: params.dir },
      selected: null,
      onPage: params.onPage,
      onSort: params.onSort,
      onActivate: onOpen,
    },
    "directoryPage",
  );

  if (directory === null) {
    return null;
  }

  return {
    ...directory,
    title: directory.path === "" ? "." : directory.path,
    world,
    href: directoryHref(
      world,
      directory,
      search,
    ),
    deadHref: unusedProdHref(world, directory.repo),
    table,
    onClose,
  };
}
