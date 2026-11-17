/** Построение фактов одного или нескольких снимков с общим каталогом целей. */
import type { FactsMap } from "../model/types.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { Node } from "../../file-graph/types.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";
import { mergeSeedFacts } from "./cache.ts";
import { extractFactsOf, type PreparsedFile } from "./extract.ts";
import { stampOneSnapshot } from "./snapshot.ts";
import {
  prepareFactsMaps,
  resolvePreparedFacts,
  type BuildFactsMapsOptions,
} from "./prepare.ts";

export type { PreparsedFile } from "./extract.ts";

type BuildFactsOptions = {
  context?: FileGraphContext;
  /** Воркеры многокорневой сборки оставляют TSC родителю с полным каталогом. */
  deferTypes?: boolean;
  /** Run передаёт только сохранённые факты с допустимым для этого прогона разрешением. */
  seedFacts?: FactsMap;
  /** Создать и разрешить факты этих id; готовый AST берётся из preparsed, остальные — из seed. */
  extractOnly?: ReadonlySet<string>;
  /** Уже снятые факты и import-bindings одного прохода. Файл не читается. */
  preparsed?: Map<string, PreparsedFile>;
  /** Одна сессия tsc: start перед открытием, end после close. */
  onTypes?: (phase: "start" | "end") => void;
};

export function buildFactsMap(
  fileMap: Record<string, Node>,
  options?: BuildFactsOptions,
): FactsMap {
  const extractOnly =
    options?.extractOnly ??
    (options?.seedFacts ? options?.context?.resolutionFiles : undefined);

  const { factsMap, importedByFile, scopesByFile } = extractFactsOf(
    fileMap,
    extractOnly,
    options?.preparsed,
    undefined,
    options?.context,
  );

  mergeSeedFacts(
    fileMap,
    factsMap,
    options?.seedFacts,
    extractOnly,
  );

  stampOneSnapshot(
    fileMap,
    factsMap,
    importedByFile,
    {
      extractOnly,
      onTypes: options?.onTypes,
      deferTypes: options?.deferTypes,
      scopesByFile,
    },
  );

  return factsMap;
}

/** N снимков → N facts-map; TSC видит соседей, `origin.repo` если decl в другом снимке. */
export function buildFactsMaps(
  snapshots: RootSnapshot[],
  options?: BuildFactsMapsOptions,
): Record<string, FactsMap> {
  return resolvePreparedFacts(
    snapshots,
    prepareFactsMaps(snapshots, options),
    options?.onTypes,
  );
}
