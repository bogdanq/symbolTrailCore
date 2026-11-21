/** Сопоставление исходных import-binding с разрешёнными файловыми рёбрами. */
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { ResolvedImport } from "../../file-graph/import-targets.ts";
import type { ImportOrigin } from "./types.ts";
import { addLoaderResults } from "./loader-results.ts";
import { bindingEdge, indexImportEdges } from "./binding-edges.ts";

/** local → importedName → file-map `to` (+ `repo` с ребра, если соседний снимок). `*` / нет `to` — не якорь. */
export function localOriginsFromBindings(
  file: Node,
  bindings: Iterable<[string, { source: string; importedName: string }]>,
  imports?: readonly RawImport[],
  resolved?: ReadonlyMap<string, ResolvedImport | null>,
): Map<string, ImportOrigin> {
  const map = new Map<string, ImportOrigin>();
  const declarations = new Map(bindings);
  const edges = indexImportEdges(file, imports);

  for (const [local, binding] of declarations) {
    if (binding.importedName === "*") continue;

    const edge = bindingEdge(
      edges,
      binding.source,
      binding.importedName,
      resolved?.get(binding.source),
    );

    if (!edge) continue;

    const origin: ImportOrigin = {
      to: edge.to,
      importedName: binding.importedName,
    };

    if (edge.repo) origin.repo = edge.repo;

    map.set(local, origin);
  }

  addLoaderResults(
    map,
    declarations,
    imports,
    resolved,
  );

  return map;
}
