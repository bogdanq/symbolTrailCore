/** Локальные связи снимка и последующее уточнение семантических целей. */
import type { FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscWorld } from "../semantic/world.ts";
import { originFiles } from "../resolution/paths.ts";
import { stampOrigin } from "../local/stamp.ts";
import { stampImportResults } from "../imports/loader-results.ts";
import type { ImportOrigin } from "../imports/types.ts";
import { LocalFactIndexes } from "../resolution/fact-index.ts";
import { stampTscScip, type SemanticContext } from "../semantic/stamp.ts";
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";

/** Локальный origin и уточнение типов для выбранных фактов; готовый AST не отменяет resolve. */
export function stampOneSnapshot(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  importedByFile: Map<string, Map<string, ImportOrigin>>,
  options: {
    extractOnly?: ReadonlySet<string>;
    catalog?: Record<string, FactsMap>;
    currentRepo?: string;
    onTypes?: (phase: "start" | "end") => void;
    world?: TscWorld;
    deferTypes?: boolean;
    fileMaps?: ReadonlyMap<string, Record<string, Node>>;
    semanticContext?: SemanticContext;
    localIndexes?: LocalFactIndexes;
    scopesByFile?: ReadonlyMap<string, BindingScopes>;
  } = {},
): void {
  const {
    extractOnly,
    catalog,
    currentRepo,
    onTypes,
    world,
    deferTypes,
    fileMaps,
    semanticContext,
    localIndexes,
    scopesByFile,
  } = options;

  const indexes = localIndexes ?? new LocalFactIndexes();

  for (const file of originFiles(fileMap, extractOnly)) {
    const facts = factsMap[file.id]?.facts ?? [];

    indexes.of(facts, scopesByFile?.get(file.id));

    stampOrigin(
      file.id,
      facts,
      importedByFile.get(file.id) ?? new Map(),
      factsMap,
      catalog,
      currentRepo,
      fileMap,
      indexes,
      fileMaps,
    );

    for (const fact of facts) {
      if (
        fact.role === "call" &&
        !fact.object &&
        fact.originResolution?.target === "binding" &&
        fact.origin?.symbol
      ) {
        fact.binding = { ...fact.origin, symbol: fact.origin.symbol };
      }
    }
  }

  if (deferTypes || (extractOnly && extractOnly.size === 0)) return;

  stampTscScip(
    fileMap,
    factsMap,
    onTypes,
    extractOnly,
    world,
    importedByFile,
    semanticContext,
  );

  for (const file of originFiles(fileMap, extractOnly)) {
    stampImportResults(
      factsMap[file.id]?.facts ?? [],
      importedByFile.get(file.id) ?? new Map(),
      file.id,
    );
  }
}
