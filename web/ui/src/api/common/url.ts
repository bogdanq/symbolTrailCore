export function worldUrl(world: string, kind: string): string {
  return `/api/w/${encodeURIComponent(world)}/${kind}`;
}

export function queryUrl(
  world: string,
  kind: string,
  params: URLSearchParams,
): string {
  return `${worldUrl(world, kind)}?${params.toString()}`;
}
