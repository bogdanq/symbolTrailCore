import type { InEdge, Node } from "../../code-index/file-graph";
import type { ExportMatcher } from "./types";

export function matchingExportNames(
  node: Node,
  targetId: string,
  symbol?: string,
  matchesExport?: ExportMatcher,
  specifiers?: ReadonlySet<string>,
): string[] {
  const names: string[] = [];

  for (const [name, site] of Object.entries(node.exports)) {
    if (site.file !== targetId) continue;

    if (specifiers && !specifiers.has(name)) continue;

    if (matchesExport ? !matchesExport(site, name) : symbol && name !== symbol)
      continue;

    names.push(name);
  }

  return names;
}

export function broughtNames(
  node: Node,
  edge: InEdge,
  targetId: string,
  symbol?: string,
  matchesExport?: ExportMatcher,
): string[] {
  if (edge.sideEffect) return [];

  const specs = new Set(edge.specifiers?.length ? edge.specifiers : ["*"]);
  const star = specs.has("*");

  if (symbol && matchesExport) {
    return matchingExportNames(
      node,
      targetId,
      symbol,
      matchesExport,
      star ? undefined : specs,
    );
  }

  if (star) {
    const names = matchingExportNames(
      node,
      targetId,
      symbol,
    );

    if (names.length > 0) return names;

    if (edge.from && node.id === targetId) {
      if (symbol) return [symbol];

      return [...specs].filter((name) => name !== "*");
    }

    return names;
  }

  if (symbol) return specs.has(symbol) ? [symbol] : [];

  const listed = [...specs];

  if (node.id === targetId) return listed;

  return listed.filter((name) => node.exports[name]?.file === targetId);
}
