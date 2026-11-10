import type { ChainRow } from "@/api/chain/types";
import type { TableSort } from "@/shared/types/table";

type SortState = TableSort;

export type Column = {
  id: string;
  header: string;
  width: number;
  mono?: boolean;
  sortValue: (row: ChainRow) => string | number;
  cell: (row: ChainRow) => string;
  title?: (row: ChainRow) => string;
};

export type DeclTableProps = {
  className?: string;
  rows: readonly ChainRow[];
  selected: string | null;
  onSelect: (id: string) => void;
  total?: number;
  page?: number;
  sort?: SortState;
  onSort?: (sort: SortState) => void;
};
