/** Обогащение фактов через собственный или переиспользуемый семантический контекст. */
import type { FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscWorld } from "./world.ts";
import type { ImportOriginsByFile } from "../imports/types.ts";
import { hasNameOverrides, hasOriginHoles } from "../resolution/origin.ts";
import { closeAfterSemanticFailure } from "./errors.ts";
import { createSemanticContext, type SemanticContext } from "./context.ts";

export { createSemanticContext, type SemanticContext };

function factsIn(
  factsMap: FactsMap,
  ids: ReadonlySet<string> | undefined,
): FactsMap {
  if (!ids) return factsMap;

  const slice: FactsMap = {};

  for (const id of ids) {
    const group = factsMap[id];

    if (group) slice[id] = group;
  }

  return slice;
}

export function stampTscScip(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  onTypes?: (phase: "start" | "end") => void,
  extractOnly?: ReadonlySet<string>,
  world?: TscWorld,
  importedByFile?: ImportOriginsByFile,
  context?: SemanticContext,
) {
  const scope = factsIn(factsMap, extractOnly);

  if (!hasOriginHoles(scope) && !hasNameOverrides(scope)) return;

  onTypes?.("start");

  const active = context ?? createSemanticContext(fileMap, world);

  try {
    active.resolve(
      factsMap,
      extractOnly,
      importedByFile,
    );
  }

  catch (error) {
    throw closeAfterSemanticFailure(error, () => {
      if (!context) active.close();

      onTypes?.("end");
    });
  }

  if (!context) active.close();

  onTypes?.("end");
}
