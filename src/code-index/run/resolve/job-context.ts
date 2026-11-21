/** Неизменяемая витрина объявлений для семантических исполнителей. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { SemanticContext, SemanticReadContext } from "./protocol.ts";
import {
  appendWriteSite,
  type WriteSites,
} from "../../fact-graph/semantic/write-sites.ts";

export function contextOf(
  snapshots: RootSnapshot[],
  catalog: Record<string, FactsMap>,
  stored?: SemanticReadContext,
): SemanticContext {
  const declarations: Record<string, FactsMap> = {};

  const writeSites: WriteSites = new Map(
    [...(stored?.writeSites ?? [])].map(([name, sites]) => [name, [...sites]]),
  );

  for (const snapshot of snapshots) {
    const files: FactsMap = { ...stored?.declarations[snapshot.name] };

    for (const [id, group] of Object.entries(catalog[snapshot.name] ?? {})) {
      const facts: FactsMap[string]["facts"] = [];

      for (const fact of group.facts) {
        if (fact.role === "decl") facts.push(fact);

        const file = snapshot.fileMap[id];

        if (file)
          appendWriteSite(
            writeSites,
            file.absPath,
            fact,
          );
      }

      files[id] = { facts };
    }

    Object.defineProperty(
      declarations,
      snapshot.name,
      {
        value: files,
        enumerable: true,
        writable: true,
        configurable: true,
      },
    );
  }

  const compact = snapshots.map((snapshot): RootSnapshot => ({
    name: snapshot.name,
    path: snapshot.path,
    ...(snapshot.pkg ? { pkg: snapshot.pkg } : {}),
    ...(snapshot.alias ? { alias: snapshot.alias } : {}),
    ...(snapshot.sourceRoot ? { sourceRoot: snapshot.sourceRoot } : {}),
    ...(snapshot.exposes !== undefined ? { exposes: snapshot.exposes } : {}),
    ...(snapshot.federationName
      ? { federationName: snapshot.federationName }
      : {}),
    ...(snapshot.configuration
      ? { configuration: snapshot.configuration }
      : {}),
    fileMap: Object.fromEntries(
      Object.entries(snapshot.fileMap).map(([id, node]) => [
        id,
        {
          id: node.id,
          absPath: node.absPath,
          exports: node.exports,
          out: [],
          in: [],
        },
      ]),
    ),
  }));

  return { snapshots: compact, declarations, writeSites };
}
