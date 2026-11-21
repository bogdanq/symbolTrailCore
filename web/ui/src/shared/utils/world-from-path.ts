const WORLD_PATH = /^\/w\/([^/]+)/;

export function worldNameFromPath(pathname: string): string {
  const match = WORLD_PATH.exec(pathname);

  if (!match?.[1]) {
    return "";
  }

  return decodeURIComponent(match[1]);
}
