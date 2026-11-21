/** Непосредственно созданный экземпляр доказывает владельца реализации метода. */
import {
  isCallExpression,
  isNewExpression,
  isPropertyAccessExpression,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { FactsMap } from "../../model/types.ts";
import { originTargetOf, type OriginHit } from "../../resolution/origin.ts";
import { originFileOfAbs, type TscSession } from "../../semantic/session.ts";
import { followSymbol, unwrap, type AliasHit } from "../symbols/aliases.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";
import type { LocalFactIndexes } from "../../resolution/fact-index.ts";

export function constructedMemberHit(
  session: TscSession,
  factsMap: FactsMap,
  call: TsNode,
  name: string,
  memo: Map<number, AliasHit>,
  indexes: LocalFactIndexes,
): OriginHit | undefined {
  if (!isCallExpression(call)) return undefined;

  const expression = unwrap(call.expression);

  if (!isPropertyAccessExpression(expression)) return undefined;

  const receiver = unwrap(expression.expression);

  if (!isNewExpression(receiver)) return undefined;

  const { project } = session;
  const checker = project.checker;
  const raw = checker.getSymbolAtLocation(unwrap(receiver.expression));

  if (!raw || checker.isUnknownSymbol(raw)) return undefined;

  const constructor = followSymbol(
    session,
    raw,
    memo,
  );

  const owner = hitFromSymbol(
    session,
    factsMap,
    constructor,
  );

  const handle = constructor.valueDeclaration ?? constructor.declarations[0];

  if (!owner || !handle) return undefined;

  const target = originFileOfAbs(
    session,
    factsMap,
    handle.path,
  );

  if (!target) return undefined;

  const index = indexes.of(target.facts);

  if (!index.classSymbols.has(owner.symbol)) return undefined;

  const member = index.member(
    owner.symbol,
    name,
    true,
  );

  if (!member) return undefined;

  return {
    file: target.file,
    symbol: member.symbol,
    target: originTargetOf(member),
    ...("repo" in target ? { repo: target.repo } : {}),
  };
}
