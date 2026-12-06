import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { FileTableRow } from "@/api/files/types";
import { DataTable } from "@/shared/components/data-table";
import type { DataColumn } from "@/shared/components/data-table";
import { surface } from "@/shared/constants/surface";
import type { TableSort } from "@/shared/types/table";
import { fileHref } from "@/shared/utils/address";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { nodeId } from "@/shared/utils/node-id";

type FileTableProps = {
  className?: string;
  world: string;
  rows: readonly FileTableRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: TableSort | null;
  onPage: (page: number) => void;
  onSort: (sort: TableSort) => void;
  selected: string | null;
  onActivate: (id: string) => void;
};

function columnsOf(world: string): DataColumn<FileTableRow>[] {
  return [
    {
      id: "repo",
      header: "репозиторий",
      sortValue: (row) => row.repo,
      cell: (row) => row.repo,
    },
    {
      id: "path",
      header: "путь",
      sortValue: (row) => row.id,
      cell: (row) => row.id,
    },
    {
      id: "tag",
      header: "вид",
      sortValue: (row) => (row.tag === "test" ? "test" : "prod"),
      cell: (row) => (row.tag === "test" ? "test" : "prod"),
    },
    {
      id: "in",
      header: "входящие",
      sortValue: (row) => row.inCount,
      cell: (row) => formatNumber(row.inCount),
    },
    {
      id: "out",
      header: "исходящие",
      sortValue: (row) => row.outCount,
      cell: (row) => formatNumber(row.outCount),
    },
    {
      id: "open",
      header: "",
      cell: (row) => (
        <Link
          to={fileHref(
            world,
            row.repo,
            row.id,
          )}
          className={cn(surface.control, "px-2 py-1")}
        >
          подробнее о файле
        </Link>
      ),
    },
  ];
}

export function FileTable({
  className,
  world,
  rows,
  total,
  page,
  pageSize,
  sort,
  onPage,
  onSort,
  selected,
  onActivate,
}: FileTableProps) {
  const columns = useMemo(() => columnsOf(world), [world]);

  return (
    <div className={cn("flex shrink-0 flex-col gap-2", className)}>
      <p className="text-[13px] text-gray-500">файлы {formatNumber(total)}</p>
      <DataTable
        className="max-h-72 overflow-auto rounded-lg border border-gray-200 bg-white"
        rows={rows}
        columns={columns}
        selected={selected}
        onActivate={onActivate}
        rowId={fileRowId}
        page={page}
        pageSize={pageSize}
        sort={sort}
        total={total}
        onPage={onPage}
        onSort={onSort}
      />
    </div>
  );
}

function fileRowId(row: FileTableRow): string {
  return nodeId(row.repo, row.id);
}
