import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { FileTableRow } from "@/api/files/types";
import { DataTable } from "@/shared/components/data-table";
import type { DataColumn } from "@/shared/components/data-table";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import type { RemoteTableModel } from "@/shared/types/table";
import { fileHref } from "@/shared/utils/address";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { nodeId } from "@/shared/utils/node-id";

type RepoFileTableProps = {
  world: string;
  href: string;
  table: RemoteTableModel<FileTableRow>;
};

export function RepoFileTable({ world, href, table }: RepoFileTableProps) {
  const columns = useMemo(() => columnsOf(world, href), [world, href]);

  if (table.status === "pending") {
    return <ScreenSkeleton />;
  }

  if (table.status === "error") {
    return <QueryError error={table.error} onRetry={table.onRetry} />;
  }

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <p className="text-[13px] text-gray-500">
        файлы {formatNumber(table.total)}
      </p>
      <DataTable
        className="max-h-72 overflow-auto rounded-lg border border-gray-200 bg-white"
        rows={table.rows}
        columns={columns}
        selected={table.selected}
        onActivate={table.onActivate}
        rowId={fileRowId}
        page={table.page}
        pageSize={table.pageSize}
        sort={table.sort}
        total={table.total}
        onPage={table.onPage}
        onSort={table.onSort}
      />
    </div>
  );
}

function columnsOf(world: string, href: string): DataColumn<FileTableRow>[] {
  return [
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
      id: "prod",
      header: "мёртвые prod",
      sortValue: (row) => row.prod,
      cell: (row) => (
        <Link to={href} className="text-[13px] text-blue-600">
          {formatNumber(row.prod)}
        </Link>
      ),
    },
    {
      id: "test",
      header: "мёртвые test",
      sortValue: (row) => row.test,
      cell: (row) => (
        <Link to={href} className="text-[13px] text-blue-600">
          {formatNumber(row.test)}
        </Link>
      ),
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

function fileRowId(row: FileTableRow): string {
  return nodeId(row.repo, row.id);
}
