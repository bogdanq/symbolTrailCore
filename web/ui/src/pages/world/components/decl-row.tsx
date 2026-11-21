import type { ChainRow } from "@/api/chain/types";
import { useRowActivation } from "@/shared/hooks/use-row-activation";
import { cn } from "@/shared/utils/cn";
import { COLUMNS } from "../utils/decl-columns";

type DeclRowProps = {
  id: string;
  row: ChainRow;
  selected: boolean;
  onSelect: (id: string) => void;
};

export function DeclRow({ id, row, selected, onSelect }: DeclRowProps) {
  const activation = useRowActivation(id, onSelect);

  return (
    <tr
      tabIndex={0}
      aria-selected={selected}
      className={cn(
        "cursor-pointer hover:bg-gray-50",
        "focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500/20",
        selected && "bg-blue-50",
      )}
      onClick={activation.onClick}
      onKeyDown={activation.onKeyDown}
    >
      {COLUMNS.map((column) => {
        const text = column.cell(row);
        const tip = column.title?.(row);

        return (
          <td
            key={column.id}
            title={tip !== undefined && tip !== "" ? tip : undefined}
            className={cn(
              "box-border h-9 overflow-hidden border-b border-gray-200",
              "px-3 align-middle text-ellipsis whitespace-nowrap",
              "text-[13px] text-gray-900",
              column.mono && "font-mono",
            )}
          >
            {text}
          </td>
        );
      })}
    </tr>
  );
}
