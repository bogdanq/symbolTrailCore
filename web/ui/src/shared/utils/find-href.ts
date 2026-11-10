import { worldNameFromPath } from "./world-from-path";

const REPO_PATH = /^\/w\/[^/]+\/r\/([^/]+)/;

export function findHref(pathname: string): string {
  const world = worldNameFromPath(pathname);
  const repoMatch = REPO_PATH.exec(pathname);
  const repo = repoMatch?.[1] ? decodeURIComponent(repoMatch[1]) : "";
  const parts: string[] = [];

  if (world) {
    parts.push(`world:${world}`);
  }

  if (repo) {
    parts.push(`repo:${repo}`);
  }

  if (parts.length === 0) {
    return "/find";
  }

  const params = new URLSearchParams();

  params.set("q", parts.join(" "));

  return `/find?${params.toString()}`;
}
