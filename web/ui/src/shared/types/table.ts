export type TableSort = {
  id: string;
  dir: "asc" | "desc";
};

export type PagerModel = {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
};

export type TableControls = {
  sort: TableSort;
  selected: string | null;
  onPage: (page: number) => void;
  onSort: (sort: TableSort) => void;
  onActivate: (id: string) => void;
};

export type RemoteTableModel<Row> = TableControls & {
  onRetry: () => void;
} & (
    | { status: "pending" }
    | { status: "error"; error: unknown }
    | {
        status: "ready";
        rows: readonly Row[];
        total: number;
        page: number;
        pageSize: number;
      }
  );
