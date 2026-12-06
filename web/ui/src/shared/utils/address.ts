export function fileHref(world: string, repo: string, file: string): string {
  const path = file
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  const worldPart = encodeURIComponent(world);
  const repoPart = encodeURIComponent(repo);

  return `/w/${worldPart}/r/${repoPart}/f/${path}`;
}

export function fileLineHref(
  world: string,
  repo: string,
  file: string,
  line: number | undefined,
): string {
  const href = fileHref(
    world,
    repo,
    file,
  );

  if (line === undefined) {
    return href;
  }

  return `${href}?line=${line}`;
}

export function symbolHref(
  world: string,
  repo: string,
  file: string,
  symbol: string,
  line?: number,
): string {
  const params = new URLSearchParams({ file, symbol });

  if (line !== undefined) {
    params.set("line", String(line));
  }

  const worldPart = encodeURIComponent(world);
  const repoPart = encodeURIComponent(repo);

  return `/w/${worldPart}/r/${repoPart}/s?${params.toString()}`;
}

export function withTest(
  prev: URLSearchParams,
  hide: boolean,
): URLSearchParams {
  const next = new URLSearchParams(prev);

  if (hide) {
    next.set("test", "0");
  }

  else {
    next.delete("test");
  }

  return next;
}

export function withNode(prev: URLSearchParams, node: string): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set("node", node);

  return next;
}
