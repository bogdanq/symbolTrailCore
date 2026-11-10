import { useCallback } from "react";
import type { DataTableProps } from "@/shared/types/data-table";
import { nextSort } from "@/shared/utils/data-table";
import { pageCountOf } from "@/shared/utils/pagination";

type TableStateProps<Row> = Omit<
  DataTableProps<Row>,
  "className" | "selected" | "onActivate" | "rowId"
>;

export function useDataTable<Row>({
  rows,
  page,
  pageSize,
  sort,
  total,
  onPage,
  onSort,
}: TableStateProps<Row>) {
  const pageCount = pageCountOf(total, pageSize);
  const safePage = Math.max(0, page);

  const toggleSort = useCallback(
    (id: string) => onSort(nextSort(sort, id)),
    [sort, onSort],
  );

  const go = useCallback(
    (next: number) => {
      onPage(Math.min(pageCount - 1, Math.max(0, next)));
    },
    [pageCount, onPage],
  );

  return {
    sort,
    pageRows: rows,
    start: safePage * pageSize,
    showPager: total > 0,
    toggleSort,
    pager: { page: safePage, pageSize, total, onPage: go },
  };
}
