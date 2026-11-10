/** Цель отдельной декларации: индекс, подтверждённый пакет или отсутствие доказательства. */
import type { NodeHandle, Symbol } from "../../../ts-runtime/sync.ts";
import { isIdentifier } from "../../../ts-runtime/ast.ts";
import type { FactsMap, LibCard, TargetCandidate } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { indexedTargetKey } from "../../resolution/target-candidates.ts";
import { libCardsForHandle } from "../../libraries/typescript.ts";
import { libTargetKey } from "../../libraries/references.ts";
import { hitForHandle } from "./handle.ts";
import { assignmentValue } from "./assignment-value.ts";
import { declarationValue } from "./definition.ts";
import { assignedSymbol } from "./assigned-symbol.ts";
import { classPropertyOwner } from "./class-owner.ts";

export type PropertyTarget =
  | Exclude<TargetCandidate, { kind: "library" }>
  | { kind: "library"; card: LibCard };

function assignedTargets(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  handle: NodeHandle,
  call: boolean,
  visited: ReadonlySet<number>,
): (PropertyTarget | undefined)[] | undefined {
  const node = handle.resolve(session.project);
  const value = node && assignmentValue(node) && declarationValue(node);

  if (
    !node ||
    !value ||
    !isIdentifier(value) ||
    classPropertyOwner(node, symbol.name)
  )
    return undefined;

  const referenced = assignedSymbol(session, value);

  if (!referenced) return [undefined];

  const declarations = referenced.declarations.length
    ? referenced.declarations
    : referenced.valueDeclaration
      ? [referenced.valueDeclaration]
      : [];

  if (!declarations.length) return [undefined];

  return declarations.flatMap((declaration) =>
    targetsForPropertyDeclaration(
      session,
      factsMap,
      referenced,
      declaration,
      call,
      visited,
    ),
  );
}

export function targetsForPropertyDeclaration(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  handle: NodeHandle,
  call: boolean,
  visited: ReadonlySet<number> = new Set(),
): (PropertyTarget | undefined)[] {
  if (visited.has(symbol.id)) return [undefined];

  const seen = new Set(visited);
  seen.add(symbol.id);

  const assigned = assignedTargets(
    session,
    factsMap,
    symbol,
    handle,
    call,
    seen,
  );

  if (assigned) return assigned;

  const hit = hitForHandle(
    session,
    factsMap,
    symbol,
    handle,
  );

  if (hit?.target && hit.target !== "unresolved")
    return [{ ...hit, kind: "indexed", target: hit.target }];

  const cards = libCardsForHandle(
    session,
    symbol,
    handle,
    call,
  );

  return cards.length > 0
    ? cards.map((card) => (card ? { kind: "library", card } : undefined))
    : [undefined];
}

export function propertyTargetKey(target: PropertyTarget): string {
  if (target.kind === "indexed") return indexedTargetKey(target);

  return `library:${libTargetKey(target.card)}`;
}

/** Перегрузки одной декларации не становятся разными целями без выбранной сигнатуры. */
export function mergePropertyTarget(
  previous: PropertyTarget | undefined,
  candidate: PropertyTarget,
): PropertyTarget {
  if (
    previous?.kind !== "library" ||
    candidate.kind !== "library" ||
    previous.card.signature === candidate.card.signature
  )
    return previous ?? candidate;

  const { signature: _signature, ...card } = previous.card;

  return { kind: "library", card };
}
