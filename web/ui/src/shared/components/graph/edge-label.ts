import type { CanvasEdge } from "./types";

export const NESTING_LABEL = "вложенность";

export function describeEdge({ kind, site, cycle }: CanvasEdge): string {
  const label =
    kind === "parent"
      ? NESTING_LABEL
      : kind === "result"
        ? "результат"
        : (kind ?? "связь");

  const source = site?.name
    ? ` · ${site.name}${kind === "call" ? "()" : ""}:${site.line}`
    : "";

  return `${label}${source}${cycle ? " · цикл" : ""}`;
}
