export type WorldLevel = "repos" | "files" | "links" | "cycles" | "repo-cycles";

export function readLevel(value: string | null): WorldLevel {
  if (
    value === "files" ||
    value === "links" ||
    value === "cycles" ||
    value === "repo-cycles"
  ) {
    return value;
  }

  return "repos";
}

export function withLevel(prev: URLSearchParams, level: WorldLevel): URLSearchParams {
  const next = new URLSearchParams(prev);
  next.set("level", level);

  return next;
}
