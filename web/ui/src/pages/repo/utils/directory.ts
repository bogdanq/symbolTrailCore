import type { DirectoryTarget } from "../types/directory";

export function directoryHref(
  world: string,
  target: DirectoryTarget,
  search: URLSearchParams,
): string {
  const next = new URLSearchParams(search);
  next.delete("node");
  next.delete("filePage");
  next.delete("directoryPage");

  if (target.path === "") {
    next.delete("prefix");
  }

  else {
    next.set("prefix", target.path);
  }

  const base = `/w/${encodeURIComponent(world)}/r/${encodeURIComponent(target.repo)}`;
  const query = next.toString();

  return query === "" ? base : `${base}?${query}`;
}
