import type { TableSort } from "@/shared/types/table";

export function sortIdOf(
  raw: string | null,
  allowed: ReadonlySet<string>,
  fallback: string,
): string {
  return raw !== null && allowed.has(raw) ? raw : fallback;
}

export function sortDirOf(raw: string | null): TableSort["dir"] {
  return raw === "desc" ? "desc" : "asc";
}

export function withPage(
  prev: URLSearchParams,
  key: string,
  page: number,
): URLSearchParams {
  const next = new URLSearchParams(prev);

  if (page <= 0) {
    next.delete(key);

    return next;
  }

  next.set(key, String(page));

  return next;
}

export function withTableSort(
  prev: URLSearchParams,
  prefix: string,
  sort: TableSort,
): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set(`${prefix}Sort`, sort.id);
  next.set(`${prefix}Dir`, sort.dir);
  next.delete(`${prefix}Page`);

  return next;
}
