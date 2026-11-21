/** Пакет кандидатов сохраняет штатное разрешение имён, перегрузок и экспортов. */
import type { Fact } from "../../code-index/fact-graph";
import type { IndexDb } from "../../sqlite/store";
import type { GraphData, QuerySource } from "../types";
import { addressGraphReader } from "./addresses";
import { rememberFileDeclarations } from "./named-declaration-cache";
import {
  hydrateNamedDeclarations,
  type NamedAddress,
  type PendingNamedDeclaration,
} from "./named-declaration-batch";
import {
  declarationReads,
  fileReads,
  namedDeclarationReads,
} from "./read-context";

export function prefetchDeclarationNames(
  src: QuerySource,
  targets: readonly NamedAddress[],
): void {
  const graphOf = addressGraphReader(src);
  const pending = new Map<IndexDb, Map<string, PendingNamedDeclaration>>();
  const known = new Map<GraphData, Map<string, Fact | undefined>>();
  const indexed = new Map<GraphData, Set<string>>();

  function knownByName(graph: GraphData): Map<string, Fact | undefined> {
    const existing = known.get(graph);

    if (existing) return existing;

    const names = new Map<string, Fact | undefined>();

    for (const [address, fact] of declarationReads(graph) ?? []) {
      if (!fact) continue;

      const [file] = JSON.parse(address) as [string, string];
      const key = JSON.stringify([file, fact.name]);
      names.set(key, names.has(key) ? undefined : fact);
    }

    known.set(graph, names);

    return names;
  }

  for (const target of targets) {
    const graph = graphOf(target);

    if (!graph) continue;

    const cache = namedDeclarationReads(graph);
    const key = JSON.stringify([target.file, target.name]);

    if (!cache || cache.has(key)) continue;

    const facts =
      fileReads(graph, "files")?.get(target.file) ??
      (!graph.sql ? (graph.factsMap[target.file]?.facts ?? []) : undefined);

    if (facts) {
      let files = indexed.get(graph);

      if (!files) {
        files = new Set();
        indexed.set(graph, files);
      }

      if (!files.has(target.file)) {
        files.add(target.file);

        rememberFileDeclarations(
          cache,
          target.file,
          facts,
        );
      }

      if (!cache.has(key)) cache.set(key, []);

      continue;
    }

    if (!graph.sql) continue;

    let batch = pending.get(graph.sql.db);

    if (!batch) {
      batch = new Map();
      pending.set(graph.sql.db, batch);
    }

    const scoped = { ...target, repo: graph.sql.repo };

    batch.set(JSON.stringify([scoped.repo, scoped.file, scoped.name]), {
      target: scoped,
      cache,
      key,
      known: knownByName(graph).get(key),
    });
  }

  for (const [db, batch] of pending) hydrateNamedDeclarations(db, batch);
}
