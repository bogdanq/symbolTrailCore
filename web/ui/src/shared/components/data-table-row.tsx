import { useRowActivation } from "@/shared/hooks/use-row-activation";
import type { DataColumn } from "@/shared/types/data-table";
import { cn } from "@/shared/utils/cn";

type DataTableRowProps<Row> = {
  className?: string;
  id: string;
  row: Row;
  columns: readonly DataColumn<Row>[];
  selected: boolean;
  onActivate: (id: string) => void;
};

export function DataTableRow<Row>({
  className,
  id,
  row,
  columns,
  selected,
  onActivate,
}: DataTableRowProps<Row>) {
  const activation = useRowActivation(id, onActivate);

  return (
    <tr
      tabIndex={0}
      aria-selected={selected}
      className={cn(
        "cursor-pointer border-b border-gray-200 hover:bg-gray-50",
        "focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500/20",
        selected && "bg-blue-50",
        className,
      )}
      onClick={activation.onClick}
      onKeyDown={activation.onKeyDown}
    >
      {columns.map((column) => (
        <td key={column.id} className="px-3 py-2 text-[13px] text-gray-900">
          {column.cell(row)}
        </td>
      ))}
    </tr>
  );
}
