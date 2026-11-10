/** Импортный origin следует точному экспортному адресу, затем прямому объявлению. */
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { LocalFactIndexes } from "../resolution/fact-index.ts";
import type { ImportOrigin } from "../imports/types.ts";
import { importOriginOf } from "../imports/loader-results.ts";
import { originTargetOf } from "../resolution/origin.ts";
import { topLevelDecl } from "./declarations.ts";

type LocalFactIndex = ReturnType<LocalFactIndexes["of"]>;

export type ImportResolutionContext = {
  imported: ReadonlyMap<string, ImportOrigin>;
  factsMap: FactsMap;
  catalog?: Record<string, FactsMap>;
  currentRepo?: string;
  fileMap?: Record<string, Node>;
  indexes: LocalFactIndexes;
  fileMaps?: ReadonlyMap<string, Record<string, Node>>;
};

function importedDecl(
  facts: LocalFactIndex,
  importedName: string,
  inType: boolean,
): Fact | undefined {
  if (inType) {
    return (
      topLevelDecl(
        facts,
        importedName,
        "type",
      ) ??
      topLevelDecl(
        facts,
        importedName,
        "class",
      )
    );
  }

  return (
    topLevelDecl(
      facts,
      importedName,
      "function",
    ) ??
    topLevelDecl(
      facts,
      importedName,
      "class",
    ) ??
    topLevelDecl(
      facts,
      importedName,
      "variable",
    )
  );
}

/** Точный экспортный адрес приоритетнее одноимённого локального объявления. */
function exportDecl(
  fileMap: Record<string, Node> | undefined,
  factsMap: FactsMap,
  fileId: string,
  importedName: string,
  inType: boolean,
  indexes: LocalFactIndexes,
): { file: string; decl: Fact } | undefined {
  const site = fileMap?.[fileId]?.exports[importedName];

  if (site) {
    const declaration = indexes
      .of(factsMap[site.file]?.facts ?? [])
      .exported(site);

    return declaration ? { file: site.file, decl: declaration } : undefined;
  }

  if (fileMap?.[fileId]) return undefined;

  const direct = importedDecl(
    indexes.of(factsMap[fileId]?.facts ?? []),
    importedName,
    inType,
  );

  return direct ? { file: fileId, decl: direct } : undefined;
}

export function stampImported(
  fact: Fact,
  context: ImportResolutionContext,
): boolean {
  if (fact.object) return false;

  const {
    imported,
    factsMap,
    catalog,
    currentRepo,
    fileMap,
    indexes,
    fileMaps,
  } = context;

  const binding = importOriginOf(fact, imported);

  if (!binding) return false;

  const originFacts = catalog?.[binding.repo ?? currentRepo ?? ""] ?? factsMap;
  const sameSnapshot = !binding.repo || binding.repo === currentRepo;

  const followed = exportDecl(
    sameSnapshot ? fileMap : fileMaps?.get(binding.repo!),
    originFacts,
    binding.to,
    binding.importedName,
    fact.role === "type",
    indexes,
  );

  // Экспорты ambient-модуля не равны экспортам файла: контракт подтверждает TS.
  const declaration =
    followed &&
    !/\.d\.[cm]?ts$/.test(binding.to) &&
    !/\.d\.[cm]?ts$/.test(followed.file)
      ? followed.decl
      : undefined;

  fact.origin = { file: declaration && followed ? followed.file : binding.to };

  if (binding.repo && binding.repo !== currentRepo)
    fact.origin.repo = binding.repo;

  if (declaration) fact.origin.symbol = declaration.symbol;

  fact.originResolution = {
    source: "import",
    target: originTargetOf(declaration),
  };

  fact.likely = "imported";

  return true;
}
