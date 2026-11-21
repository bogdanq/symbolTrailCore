import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

import type { TableSort } from "@/shared/types/table";
import { pageNumberOf } from "@/shared/utils/pagination";
import {
  sortDirOf,
  sortIdOf,
  withPage,
  withTableSort,
} from "@/shared/utils/table-query";

type TableParamsOptions = {
  prefix: string;
  sorts: ReadonlySet<string>;
  defaultSort: string;
};

export function useTableParams({
  prefix,
  sorts,
  defaultSort,
}: TableParamsOptions) {
  const [search, setSearch] = useSearchParams();
  const pageKey = `${prefix}Page`;
  const page = pageNumberOf(search.get(pageKey));

  const sort = sortIdOf(
    search.get(`${prefix}Sort`),
    sorts,
    defaultSort,
  );

  const dir = sortDirOf(search.get(`${prefix}Dir`));

  const onPage = useCallback(
    (next: number) => {
      setSearch((prev) =>
        withPage(
          prev,
          pageKey,
          next,
        ),
      );
    },
    [pageKey, setSearch],
  );

  const onSort = useCallback(
    (next: TableSort) => {
      setSearch((prev) =>
        withTableSort(
          prev,
          prefix,
          next,
        ),
      );
    },
    [prefix, setSearch],
  );

  return { page, sort, dir, onPage, onSort };
}
