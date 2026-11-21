import type { ReactNode } from "react";

import type { TableSort } from "./table";

export type DataColumn<Row> = {
  id: string;
  header: string;
  sortValue?: (row: Row) => string | number;
  cell: (row: Row) => ReactNode;
};

type SortState = TableSort;

export type DataTableProps<Row> = {
  className?: string;
  rows: readonly Row[];
  columns: readonly DataColumn<Row>[];
  selected: string | null;
  onActivate: (id: string) => void;
  rowId: (row: Row) => string;
  page: number;
  pageSize: number;
  sort: SortState | null;
  total: number;
  onPage: (page: number) => void;
  onSort: (sort: SortState) => void;
};
