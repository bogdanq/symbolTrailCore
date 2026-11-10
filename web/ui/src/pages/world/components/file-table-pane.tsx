import type { FileTableRow } from "@/api/files/types";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import type { RemoteTableModel } from "@/shared/types/table";
import { FileTable } from "./file-table";

type FileTablePaneProps = {
  className?: string;
  world: string;
  table: RemoteTableModel<FileTableRow>;
};

export function FileTablePane({ className, world, table }: FileTablePaneProps) {
  if (table.status === "pending") {
    return <ScreenSkeleton className={className} />;
  }

  if (table.status === "error") {
    return (
      <QueryError
        className={className}
        error={table.error}
        onRetry={table.onRetry}
      />
    );
  }

  return (
    <FileTable
      className={className}
      world={world}
      rows={table.rows}
      total={table.total}
      page={table.page}
      pageSize={table.pageSize}
      sort={table.sort}
      onPage={table.onPage}
      onSort={table.onSort}
      selected={table.selected}
      onActivate={table.onActivate}
    />
  );
}
