import { useDataTable } from "@/shared/hooks/use-data-table";
import type { DataTableProps } from "@/shared/types/data-table";
import { cn } from "@/shared/utils/cn";

import { DataTableRow } from "./data-table-row";
import { Pager } from "./pager";
import { TableSortHeader } from "./table-sort-header";

export type { DataColumn, DataTableProps } from "@/shared/types/data-table";

export function DataTable<Row>({
  className,
  selected,
  onActivate,
  rowId,
  ...props
}: DataTableProps<Row>) {
  const table = useDataTable(props);

  return (
    <div className={cn("overflow-auto", className)}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-gray-200">
            {props.columns.map((column) => (
              <TableSortHeader
                key={column.id}
                id={column.id}
                label={column.header}
                sortable={column.sortValue !== undefined}
                sort={table.sort}
                onSort={table.toggleSort}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {table.pageRows.map((row, index) => {
            const id = rowId(row);

            return (
              <DataTableRow
                key={`${id}:${table.start + index}`}
                id={id}
                row={row}
                columns={props.columns}
                selected={selected === id}
                onActivate={onActivate}
              />
            );
          })}
        </tbody>
      </table>

      {table.showPager && (
        <Pager
          className="border-t border-gray-200 px-3 py-2"
          {...table.pager}
        />
      )}
    </div>
  );
}
