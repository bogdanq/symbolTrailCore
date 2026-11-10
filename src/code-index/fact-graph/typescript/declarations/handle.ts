import { isIdentifier, SyntaxKind } from "../../../ts-runtime/ast.ts";
import type { NodeHandle, Symbol } from "../../../ts-runtime/sync.ts";
import type { FactsMap } from "../../model/types.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import { originFileOfAbs, type TscSession } from "../../semantic/session.ts";
import { hitFromDeclaration } from "./fact-match.ts";
import { assignmentValue } from "./assignment-value.ts";
import { assignedSymbol } from "./assigned-symbol.ts";
import { classPropertyOwner } from "./class-owner.ts";
import { declarationDefinition, declarationValue } from "./definition.ts";

export function hitForHandle(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  handle: NodeHandle | undefined,
  followAssignedValue = false,
  visited?: Set<number>,
): OriginHit | undefined {
  if (!handle || visited?.has(symbol.id)) return undefined;

  const target = originFileOfAbs(
    session,
    factsMap,
    handle.path,
  );

  if (!target) return undefined;

  const node = handle.resolve(session.project);

  if (!node || node.kind === SyntaxKind.SourceFile) return undefined;

  const value = declarationValue(node);

  if (
    followAssignedValue &&
    assignmentValue(node) &&
    value &&
    isIdentifier(value) &&
    !classPropertyOwner(node, symbol.name)
  ) {
    const referenced = assignedSymbol(session, value);

    if (!referenced) return undefined;

    const seen = visited ?? new Set<number>();
    seen.add(symbol.id);

    return hitForHandle(
      session,
      factsMap,
      referenced,
      referenced.valueDeclaration ?? referenced.declarations[0],
      true,
      seen,
    );
  }

  const { definition, ...span } = declarationDefinition(
    node,
    value,
    symbol.name,
  );

  return hitFromDeclaration(
    session,
    target,
    definition,
    span,
  );
}
