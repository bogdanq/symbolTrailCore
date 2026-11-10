/** origin.symbol: дыры после локального штампа Block 1. Не трогает уже проставленный symbol. */
import type {
  DeclKind,
  Fact,
  OriginSource,
  OriginTarget,
} from "../model/types.ts";

export type OriginHit = {
  file: string;
  symbol: string;
  repo?: string;
  target?: OriginTarget;
};

export { needsOrigin, hasOriginHoles, hasNameOverrides } from "./holes.ts";

export { indexRootOf, normPath } from "./paths.ts";

export { identOffset, lineStarts } from "./origin-position.ts";

const DECLARATION_PRIORITY: Partial<Record<DeclKind, number>> = {
  function: 0,
  class: 1,
  method: 2,
  type: 3,
};

/** С end требуется покрывающий span AST-декларации; без него доступен поиск по строке. */
export function declAtPosition(
  facts: Fact[],
  pos: number,
  line: number,
  name?: string,
  end?: number,
): Fact | undefined {
  let covering: Fact | undefined;
  let namedCovering: Fact | undefined;
  let onLine: Fact | undefined;
  let namedOnLine: Fact | undefined;
  let preferred: Fact | undefined;
  let preferredPriority = Infinity;

  for (const fact of facts) {
    if (fact.role !== "decl") continue;

    if (end != null && fact.span_end !== end) continue;

    if (fact.line === line) {
      onLine ??= fact;

      if (fact.name === name) namedOnLine ??= fact;
    }

    if (name && fact.name === name && fact.declKind) {
      const rank = DECLARATION_PRIORITY[fact.declKind];

      if (rank != null && rank < preferredPriority) {
        preferred = fact;
        preferredPriority = rank;
      }
    }

    if (
      fact.span_start == null ||
      fact.span_end == null ||
      fact.span_start > pos ||
      pos >= fact.span_end
    )
      continue;

    if (!covering || fact.span_start >= (covering.span_start ?? -Infinity))
      covering = fact;

    if (
      name &&
      fact.name === name &&
      (!namedCovering ||
        fact.span_start >= (namedCovering.span_start ?? -Infinity))
    ) {
      namedCovering = fact;
    }
  }

  if (end != null) return namedCovering ?? covering;

  return (
    namedCovering ?? covering ?? (name ? (namedOnLine ?? preferred) : onLine)
  );
}

export function originTargetOf(
  declaration?: Fact,
  contract = false,
): OriginTarget {
  if (!declaration) return "unresolved";

  if (
    contract ||
    declaration.declKind === "type" ||
    declaration.declKind === "type-parameter"
  )
    return "contract";

  if (
    declaration.declKind === "parameter" ||
    declaration.declKind === "variable"
  )
    return "binding";

  return "declaration";
}

export function stampHit(
  fact: Fact,
  hit: OriginHit,
  fileId: string,
  source: OriginSource,
) {
  const { target, ...origin } = hit;

  if (
    fact.role === "decl" &&
    origin.file === fileId &&
    origin.symbol === fact.symbol &&
    !origin.repo
  )
    return;

  fact.origin = origin;
  fact.originResolution = { source, target: target ?? "unresolved" };

  if (!fact.likely && (hit.repo || hit.file !== fileId))
    fact.likely = "imported";
}
