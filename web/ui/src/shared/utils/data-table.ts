import type { TableSort } from "@/shared/types/table";

export function nextSort(current: TableSort | null, id: string): TableSort {
  if (current?.id === id) {
    return { id, dir: current.dir === "asc" ? "desc" : "asc" };
  }

  return { id, dir: "asc" };
}
