/** Согласованная цель свойства по объединению или пересечению типа получателя. */
import { TypeFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import {
  getTokenAtPosition,
  isElementAccessExpression,
  isPropertyAccessExpression,
} from "../../../ts-runtime/ast.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { stampPropertyConsensus } from "../declarations/resolve.ts";
import { hasMultiplePropertyDeclarations } from "../declarations/property-symbol.ts";

export function stampAccessConsensus(
  context: { session: TscSession; factsMap: FactsMap },
  file: Node,
  fact: Fact,
  position: number,
  symbol: Symbol,
): boolean {
  if (!hasMultiplePropertyDeclarations(context.session, symbol)) return false;

  const source = context.session.project.program.getSourceFile(file.absPath);
  const access = source && getTokenAtPosition(source, position).parent;

  const receiver =
    access &&
    (isPropertyAccessExpression(access) || isElementAccessExpression(access))
      ? access.expression
      : undefined;

  const type =
    receiver && context.session.project.checker.getTypeAtLocation(receiver);

  return stampPropertyConsensus(
    context.session,
    context.factsMap,
    fact,
    file.id,
    symbol,
    type && type.flags & TypeFlags.Intersection ? "intersection" : "union",
  );
}
