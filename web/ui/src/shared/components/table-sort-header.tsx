import { Button } from "@base-ui/react/button";

import { useSortHeader } from "@/shared/hooks/use-sort-header";
import type { TableSort } from "@/shared/types/table";
import { cn } from "@/shared/utils/cn";

type TableSortHeaderProps = {
  className?: string;
  id: string;
  label: string;
  sortable: boolean;
  sort: TableSort | null;
  onSort: (id: string) => void;
};

export function TableSortHeader({
  className,
  id,
  label,
  sortable,
  sort,
  onSort,
}: TableSortHeaderProps) {
  const { active, ariaSort, mark, onClick } = useSortHeader(
    id,
    sort,
    onSort,
  );

  return (
    <th
      scope="col"
      aria-sort={sortable ? ariaSort : undefined}
      className={cn("px-3 py-2 text-left font-medium", className)}
    >
      {sortable ? (
        <Button
          type="button"
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-md",
            "px-1 py-0.5 text-[13px] text-gray-500",
            "hover:bg-gray-50 hover:text-gray-900",
            "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
            active && "text-blue-700",
          )}
          onClick={onClick}
        >
          {label}
          <span aria-hidden="true">{mark}</span>
        </Button>
      ) : (
        <span className="text-[13px] text-gray-500">{label}</span>
      )}
    </th>
  );
}
