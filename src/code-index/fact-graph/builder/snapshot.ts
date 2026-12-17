/** Локальные связи снимка и последующее уточнение семантических целей. */
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscWorld } from "../semantic/world.ts";
import { originFiles } from "../resolution/paths.ts";
import { stampLocalOrigins } from "../local/stamp.ts";
import { stampImportResults } from "../imports/loader-results.ts";
import type { ImportOriginsByFile } from "../imports/types.ts";
import { LocalFactIndexes } from "../resolution/fact-index.ts";
import { stampInitializers } from "../resolution/initializers.ts";
import { stampTscScip, type SemanticContext } from "../semantic/stamp.ts";
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";

type SnapshotOptions = {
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
};

/** При повторном разрешении цель вызова может измениться или исчезнуть. */
function prepareBindings(facts: Fact[]): void {
  for (const fact of facts) {
    if (fact.initializedBy != null) {
      delete fact.initializedBy;
      delete fact.initializedByRepo;
    }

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

export function stampOneSnapshot(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  importedByFile: ImportOriginsByFile,
  options: SnapshotOptions = {},
): void {
  const { extractOnly, deferTypes, scopesByFile } = options;

  if (extractOnly?.size === 0) return;

  const indexes = options.localIndexes ?? new LocalFactIndexes();
  const targets = { indexes, factsMap, catalog: options.catalog };

  for (const { id } of originFiles(fileMap, extractOnly)) {
    const facts = factsMap[id]?.facts ?? [];

    stampLocalOrigins(facts, {
      ...targets,
      fileMap,
      fileId: id,
      index: indexes.of(facts, scopesByFile?.get(id)),
      imported: importedByFile.get(id) ?? new Map(),
      currentRepo: options.currentRepo,
      fileMaps: options.fileMaps,
    });

    prepareBindings(facts);
  }

  if (!deferTypes)
    stampTscScip(
      fileMap,
      factsMap,
      options.onTypes,
      extractOnly,
      options.world,
      importedByFile,
      options.semanticContext,
    );

  for (const { id } of originFiles(fileMap, extractOnly)) {
    const facts = factsMap[id]?.facts ?? [];
    const scopes = scopesByFile?.get(id);

    if (!deferTypes)
      stampImportResults(
        facts,
        importedByFile.get(id) ?? new Map(),
        id,
      );

    if (scopes)
      stampInitializers(
        facts,
        scopes,
        targets,
      );
  }
}
