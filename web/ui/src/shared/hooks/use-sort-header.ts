import { useCallback } from "react";

import type { TableSort } from "@/shared/types/table";

export function useSortHeader(
  id: string,
  sort: TableSort | null,
  onSort: (id: string) => void,
) {
  const active = sort?.id === id;

  const ariaSort = !active
    ? "none"
    : sort.dir === "asc"
      ? "ascending"
      : "descending";

  const mark = !active ? "↕" : sort.dir === "asc" ? "↑" : "↓";

  const onClick = useCallback(() => {
    onSort(id);
  }, [id, onSort]);

  return { active, ariaSort, mark, onClick } as const;
}
