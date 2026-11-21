/** Кэш принадлежит одному чтению снимка; следующая публикация его не наследует. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Fact } from "../../code-index/fact-graph";
import type { Node } from "../../code-index/file-graph";
import type { GitCommit } from "../../code-index/git";
import type { DeclRange, RelatedFacts } from "../../sqlite/store";
import type { DeclRow, FileMap, GraphData, QuerySource } from "../types";
import { withLibraryCatalogRead } from "../../sqlite/store";

export type TypeReads = {
  members: DeclRow[];
  parents: { repo: string; symbol: string }[];
  callables: DeclRow[];
};

type ReadFrame = {
  files: WeakMap<GraphData, Map<string, Fact[]>>;
  bindings: WeakMap<GraphData, Map<string, Fact[]>>;
  declFiles: WeakMap<GraphData, Map<string, Fact[]>>;
  declarations: WeakMap<GraphData, Map<string, Fact | undefined>>;
  named: WeakMap<GraphData, Map<string, Fact[]>>;
  names: WeakMap<GraphData, Map<string, string | undefined>>;
  relations: WeakMap<QuerySource, Map<string, RelatedFacts>>;
  ranges: WeakMap<GraphData, Map<string, ReadonlyMap<string, DeclRange>>>;
  types: WeakMap<QuerySource, Map<string, TypeReads>>;
  commits: WeakMap<GraphData, Map<string, GitCommit | undefined>>;
  exporters: WeakMap<FileMap, Map<string, Node[]>>;
};

const frames = new AsyncLocalStorage<ReadFrame>();

export function withQueryRead<T>(run: () => T): T {
  if (frames.getStore()) return run();

  return withLibraryCatalogRead(() =>
    frames.run(
      {
        files: new WeakMap(),
        bindings: new WeakMap(),
        declFiles: new WeakMap(),
        declarations: new WeakMap(),
        named: new WeakMap(),
        names: new WeakMap(),
        relations: new WeakMap(),
        ranges: new WeakMap(),
        types: new WeakMap(),
        commits: new WeakMap(),
        exporters: new WeakMap(),
      },
      run,
    ),
  );
}

function readCache<Owner extends object, Value>(
  caches: WeakMap<Owner, Map<string, Value>> | undefined,
  owner: Owner,
): Map<string, Value> | undefined {
  if (!caches) return undefined;

  let cache = caches.get(owner);

  if (!cache) {
    cache = new Map();
    caches.set(owner, cache);
  }

  return cache;
}

export function fileReads(
  graph: GraphData,
  kind: "files" | "bindings" | "declFiles",
): Map<string, Fact[]> | undefined {
  return readCache(frames.getStore()?.[kind], graph);
}

export function declarationReads(
  graph: GraphData,
): Map<string, Fact | undefined> | undefined {
  return readCache(frames.getStore()?.declarations, graph);
}

export function namedDeclarationReads(
  graph: GraphData,
): Map<string, Fact[]> | undefined {
  return readCache(frames.getStore()?.named, graph);
}

export function relationReads(
  src: QuerySource,
): Map<string, RelatedFacts> | undefined {
  return readCache(frames.getStore()?.relations, src);
}

export function symbolNameReads(
  graph: GraphData,
): Map<string, string | undefined> | undefined {
  return readCache(frames.getStore()?.names, graph);
}

export function declarationRangeReads(
  graph: GraphData,
): Map<string, ReadonlyMap<string, DeclRange>> | undefined {
  return readCache(frames.getStore()?.ranges, graph);
}

export function typeRelationReads(
  src: QuerySource,
): Map<string, TypeReads> | undefined {
  return readCache(frames.getStore()?.types, src);
}

export function commitReads(
  graph: GraphData,
): Map<string, GitCommit | undefined> | undefined {
  return readCache(frames.getStore()?.commits, graph);
}

export function exporterReads():
  WeakMap<FileMap, Map<string, Node[]>> | undefined {
  return frames.getStore()?.exporters;
}
