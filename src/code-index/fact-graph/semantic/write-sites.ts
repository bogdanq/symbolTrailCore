/** Компактные места записей снимка; готовятся до разделения семантических заданий. */
import type { Node } from "../../file-graph/types.ts";
import type { Fact, FactsMap } from "../model/types.ts";

export type WriteSite = { file: string; position?: number };
export type WriteSites = Map<string, WriteSite[]>;

export function appendWriteSite(
  sites: WriteSites,
  file: string,
  fact: Fact,
): void {
  if (fact.role !== "ref" || fact.access !== "write") return;

  const named = sites.get(fact.name) ?? [];

  named.push({ file, position: fact.name_start });
  sites.set(fact.name, named);
}

export function collectWriteSites(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
): WriteSites {
  const sites: WriteSites = new Map();

  for (const [id, group] of Object.entries(factsMap)) {
    const file = fileMap[id];

    if (!file) continue;

    for (const fact of group.facts)
      appendWriteSite(
        sites,
        file.absPath,
        fact,
      );
  }

  return sites;
}
