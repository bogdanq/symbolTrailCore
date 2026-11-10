import type { Crumb } from "@/shared/components/crumbs";

export type RepoView = "map" | "cycles" | "heat";

export function repoCrumbs(
  world: string,
  repo: string,
  prefix: string,
  search: URLSearchParams,
): Crumb[] {
  const worldHref = `/w/${encodeURIComponent(world)}`;
  const repoHref = `${worldHref}/r/${encodeURIComponent(repo)}`;
  const items: Crumb[] = [
    { label: world, to: worldHref },
    { label: repo, to: repoHref, kind: "repo" },
  ];
  let path = "";

  for (const part of prefix.split("/")) {
    if (part === "") {
      continue;
    }

    path = path === "" ? part : `${path}/${part}`;
    items.push({
      label: part,
      to: folderHref(repoHref, path, search),
      kind: "folder",
    });
  }

  return items;
}

function folderHref(repoHref: string, path: string, search: URLSearchParams): string {
  const params = new URLSearchParams();
  params.set("prefix", path);
  const view = search.get("view");
  const node = search.get("node");
  const test = search.get("test");

  if (view !== null && view !== "") {
    params.set("view", view);
  }

  if (node !== null && node !== "") {
    params.set("node", node);
  }

  if (test !== null && test !== "") {
    params.set("test", test);
  }

  return `${repoHref}?${params.toString()}`;
}

export function readView(value: string | null): RepoView {
  if (value === "cycles" || value === "heat") {
    return value;
  }

  return "map";
}

export function withView(prev: URLSearchParams, view: RepoView): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set("view", view);

  return next;
}

export function withPrefix(prev: URLSearchParams, prefix: string): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set("prefix", prefix);

  return next;
}

export function unusedProdHref(world: string, repo: string): string {
  const params = new URLSearchParams();
  params.set("q", `world:${world} repo:${repo}`);
  params.set("unused", "prod");

  return `/find?${params.toString()}`;
}
