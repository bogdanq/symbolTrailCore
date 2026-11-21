import { TableSortHeader } from "@/shared/components/table-sort-header";
import { cn } from "@/shared/utils/cn";

import { useDeclTable } from "../hooks/use-decl-table";
import type { DeclTableProps } from "../types/table";
import { COLUMNS, TABLE_WIDTH } from "../utils/decl-columns";
import { declNodeId } from "../utils/decls";
import { DeclRow } from "./decl-row";

function Spacer({ height }: { height: number }) {
  if (height <= 0) {
    return null;
  }

  return (
    <tr aria-hidden="true">
      <td colSpan={COLUMNS.length} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );
}

export function DeclTable(props: DeclTableProps) {
  const table = useDeclTable(props);

  return (
    <div
      ref={table.scrollerRef}
      className={cn(
        "h-full min-h-0 flex-1 overflow-auto",
        "rounded-lg border border-gray-200 bg-white shadow-sm",
        props.className,
      )}
      onScroll={table.onScroll}
    >
      <table
        className="table-fixed border-separate border-spacing-0 text-[13px]"
        style={{ width: TABLE_WIDTH }}
      >
        <colgroup>
          {COLUMNS.map((column) => (
            <col key={column.id} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead ref={table.headerRef} className="sticky top-0 z-10 bg-white">
          <tr className="border-b border-gray-200">
            {COLUMNS.map((column) => (
              <TableSortHeader
                key={column.id}
                className="border-b border-gray-200"
                id={column.id}
                label={column.header}
                sortable
                sort={table.sort}
                onSort={table.toggleSort}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          <Spacer height={table.padTop} />
          {table.visible.map((row) => {
            const id = declNodeId(
              row.repo,
              row.file,
              row.symbol,
            );

            return (
              <DeclRow
                key={id}
                id={id}
                row={row}
                selected={props.selected === id}
                onSelect={props.onSelect}
              />
            );
          })}
          <Spacer height={table.padBottom} />
        </tbody>
      </table>
    </div>
  );
}
