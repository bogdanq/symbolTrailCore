import type { ChainRow } from "@/api/chain/types";
import type { SourceSlice } from "@/api/source/types";
import type { TableSort } from "@/shared/types/table";

type DeclSort = TableSort;

export type DeclDrawer =
  | {
      status: "pending";
      title: string;
      onClose: () => void;
    }
  | {
      status: "error";
      title: string;
      error: unknown;
      onRetry: () => void;
      onClose: () => void;
    }
  | {
      status: "ready";
      title: string;
      world: string;
      onClose: () => void;
      decl: ChainRow;
      fanIn: number;
      fanOut: number;
      dead: boolean;
      source: SourceSlice | undefined;
      sourcePending: boolean;
      sourceNote: string;
    };

export type DeclPageModel = {
  status: "idle" | "pending" | "error" | "empty" | "ready";
  error: unknown;
  onRetry: () => void;
  rows: readonly ChainRow[];
  total: number;
  page: number;
  pagerPage: number;
  pageSize: number;
  sort: DeclSort;
  selected: string | null;
  nameFilter: string;
  onNameFilter: (value: string) => void;
  onPage: (page: number) => void;
  onSort: (sort: DeclSort) => void;
  onSelect: (id: string) => void;
  label: string | null;
  drawer: DeclDrawer | null;
};
