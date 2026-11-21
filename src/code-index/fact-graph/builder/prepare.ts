/** Подготовка каталога фактов и одинаковое последовательное разрешение снимков. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { TakeParsedFacts } from "./extract.ts";
import { extractFactsOf, type PreparsedFile } from "./extract.ts";
import { mergeSeedFacts } from "./cache.ts";
import type { ImportOrigin } from "../imports/types.ts";
import { createTscWorld } from "../semantic/world.ts";
import { stampOneSnapshot } from "./snapshot.ts";
import type { FactsMap } from "../model/types.ts";
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";

export type BuildFactsMapsOptions = {
  preparsed?: Record<string, Map<string, PreparsedFile>>;
  onTypes?: (repo: string, phase: "start" | "end") => void;
  /** Полный seed вне preparsed загружает run; без seed снимок собирается целиком. */
  seedFacts?: Record<string, FactsMap>;
  /** Явный срез разрешения; preparsed может содержать весь кэш синтаксиса. */
  resolveOnly?: Record<string, ReadonlySet<string>>;
  /** Внутренняя стадия владеет результатами parser IPC и может передать тело фактов. */
  takeParsedFacts?: TakeParsedFacts;
};

export type PreparedFactsMaps = {
  catalog: Record<string, FactsMap>;
  importedBySnap: Map<string, Map<string, Map<string, ImportOrigin>>>;
  extractBySnap: Map<string, ReadonlySet<string> | undefined>;
  scopesBySnap: Map<string, Map<string, BindingScopes>>;
};

export function prepareFactsMaps(
  snapshots: RootSnapshot[],
  options?: BuildFactsMapsOptions,
): PreparedFactsMaps {
  const catalog: Record<string, FactsMap> = {};

  const importedBySnap = new Map<
    string,
    Map<string, Map<string, ImportOrigin>>
  >();

  const extractBySnap = new Map<string, ReadonlySet<string> | undefined>();
  const scopesBySnap = new Map<string, Map<string, BindingScopes>>();

  for (const snap of snapshots) {
    const ready = options?.preparsed?.[snap.name];
    const seed = options?.seedFacts?.[snap.name];

    const extractOnly =
      options?.resolveOnly?.[snap.name] ??
      (seed ? snap.context?.resolutionFiles : undefined) ??
      (seed && ready ? new Set(ready.keys()) : undefined);

    const { factsMap, importedByFile, scopesByFile } = extractFactsOf(
      snap.fileMap,
      extractOnly,
      ready,
      options?.takeParsedFacts,
      snap.context,
    );

    if (extractOnly) {
      mergeSeedFacts(
        snap.fileMap,
        factsMap,
        seed,
        extractOnly,
      );
    }

    catalog[snap.name] = factsMap;
    importedBySnap.set(snap.name, importedByFile);
    extractBySnap.set(snap.name, extractOnly);
    scopesBySnap.set(snap.name, scopesByFile);
  }

  return { catalog, importedBySnap, extractBySnap, scopesBySnap };
}

export function resolvePreparedFacts(
  snapshots: RootSnapshot[],
  prepared: PreparedFactsMaps,
  onTypes?: BuildFactsMapsOptions["onTypes"],
): Record<string, FactsMap> {
  const { catalog, importedBySnap, extractBySnap, scopesBySnap } = prepared;

  const fileMaps = new Map(
    snapshots.map((snapshot) => [snapshot.name, snapshot.fileMap]),
  );

  const world =
    snapshots.length > 1 ||
    snapshots.some(
      (snap) =>
        snap.alias ||
        snap.sourceRoot ||
        snap.exposes !== undefined ||
        snap.federationName,
    )
      ? createTscWorld(snapshots, catalog)
      : undefined;

  for (const snap of snapshots) {
    const factsMap = catalog[snap.name];
    const importedByFile = importedBySnap.get(snap.name);

    if (!factsMap || !importedByFile) continue;

    stampOneSnapshot(
      snap.fileMap,
      factsMap,
      importedByFile,
      {
        extractOnly: extractBySnap.get(snap.name),
        scopesByFile: scopesBySnap.get(snap.name),
        catalog,
        currentRepo: snap.name,
        onTypes: onTypes ? (phase) => onTypes(snap.name, phase) : undefined,
        world,
        fileMaps,
      },
    );
  }

  return catalog;
}
