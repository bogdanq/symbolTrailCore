/** Индекс рёбер импорта и выбор точной цели для исходного binding. */
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { ResolvedImport } from "../../file-graph/import-targets.ts";

type ImportEdge = Node["out"][number];

type ImportEdgeIndex = {
  byName: Map<string, Node["out"]>;
  bySource: Map<string, Set<ImportEdge>>;
};

function importAddress(
  edge: Pick<RawImport, "kind" | "line" | "importRange">,
): string | undefined {
  const range = edge.importRange;

  if (range) return `${edge.kind}:${range.line}:${range.column}`;

  return edge.line === undefined ? undefined : `${edge.kind}:${edge.line}`;
}

export function indexImportEdges(
  file: Node,
  imports?: readonly RawImport[],
): ImportEdgeIndex {
  const byName = new Map<string, Node["out"]>();
  const byAddress = new Map<string, Node["out"]>();
  const bySource = new Map<string, Set<Node["out"][number]>>();

  for (const edge of file.out) {
    if (!edge.to) continue;

    const address = importAddress(edge);

    if (address) {
      const group = byAddress.get(address) ?? [];

      group.push(edge);
      byAddress.set(address, group);
    }

    for (const name of new Set(edge.specifiers)) {
      const edges = byName.get(name) ?? [];

      edges.push(edge);
      byName.set(name, edges);
    }
  }

  for (const raw of imports ?? []) {
    const address = importAddress(raw);
    const group = bySource.get(raw.source) ?? new Set<Node["out"][number]>();

    for (const edge of address ? (byAddress.get(address) ?? []) : [])
      group.add(edge);

    bySource.set(raw.source, group);
  }

  return { byName, bySource };
}

export function bindingEdge(
  index: ImportEdgeIndex,
  source: string,
  importedName: string,
  target: ResolvedImport | null | undefined,
): ImportEdge | undefined {
  // Точный промах нельзя заменять одноимённым импортом из другого модуля.
  if (target === null) return undefined;

  const edges = index.byName.get(importedName);

  if (!edges?.length) return undefined;

  const sourceEdges = index.bySource.get(source);
  const isRelative = source.startsWith(".") || source.startsWith("/");
  const trimmed = source.replace(/^\.\//, "");
  let first: ImportEdge | undefined;

  for (const edge of edges) {
    if (target) {
      if (edge.to !== target.to || edge.repo !== target.repo) continue;
    }

    else if (sourceEdges && !sourceEdges.has(edge)) continue;

    first ??= edge;

    if (isRelative) {
      if (
        edge.to === trimmed ||
        edge.to.endsWith(`/${trimmed}`) ||
        trimmed.endsWith(edge.to)
      )
        return edge;
    }

    else if (edge.repo !== first.repo || edge.to !== first.to) {
      return undefined;
    }
  }

  return first;
}
