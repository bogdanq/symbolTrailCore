import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { RepoTableRow } from "@/api/repos/types";
import { DataTable } from "@/shared/components/data-table";
import type { DataColumn } from "@/shared/components/data-table";
import { surface } from "@/shared/constants/surface";
import type { TableSort } from "@/shared/types/table";
import { cn } from "@/shared/utils/cn";
import {
  formatBytes,
  formatNumber,
  formatSnapshot,
} from "@/shared/utils/format";

type RepoTableProps = {
  className?: string;
  world: string;
  rows: readonly RepoTableRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: TableSort | null;
  onPage: (page: number) => void;
  onSort: (sort: TableSort) => void;
  selected: string | null;
  onActivate: (id: string) => void;
};

function repoHref(world: string, repo: string): string {
  const worldPart = encodeURIComponent(world);
  const repoPart = encodeURIComponent(repo);

  return `/w/${worldPart}/r/${repoPart}`;
}

function columnsOf(world: string): DataColumn<RepoTableRow>[] {
  return [
    {
      id: "name",
      header: "имя",
      sortValue: (row) => row.name,
      cell: (row) => row.name,
    },
    {
      id: "root",
      header: "путь",
      sortValue: (row) => row.root,
      cell: (row) => row.root,
    },
    {
      id: "pkg",
      header: "пакет",
      sortValue: (row) => row.pkg ?? "",
      cell: (row) => row.pkg ?? "",
    },
    {
      id: "at",
      header: "дата",
      sortValue: (row) => row.at,
      cell: (row) => formatSnapshot(row.at),
    },
    {
      id: "files",
      header: "файлы",
      sortValue: (row) => row.files,
      cell: (row) => formatNumber(row.files),
    },
    {
      id: "fanIn",
      header: "внешний fanIn",
      sortValue: (row) => row.fanIn,
      cell: (row) => formatNumber(row.fanIn),
    },
    {
      id: "sha",
      header: "число sha",
      sortValue: (row) => row.shaCount,
      cell: (row) => formatNumber(row.shaCount),
    },
    {
      id: "bytes",
      header: "размер",
      sortValue: (row) => row.bytes,
      cell: (row) => formatBytes(row.bytes),
    },
    {
      id: "open",
      header: "",
      cell: (row) => (
        <Link
          to={repoHref(world, row.name)}
          className={cn(surface.control, "px-2 py-1")}
        >
          Подробнее
        </Link>
      ),
    },
  ];
}

export function RepoTable({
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
}: RepoTableProps) {
  const columns = useMemo(() => columnsOf(world), [world]);

  return (
    <DataTable
      className={className}
      rows={rows}
      columns={columns}
      selected={selected}
      onActivate={onActivate}
      rowId={repoRowId}
      page={page}
      pageSize={pageSize}
      sort={sort}
      total={total}
      onPage={onPage}
      onSort={onSort}
    />
  );
}

function repoRowId(row: RepoTableRow): string {
  return row.name;
}
