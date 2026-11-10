/** Выбранная компилятором сигнатура ссылается только на индексируемую декларацию. */
import {
  isCallExpression,
  isNewExpression,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import {
  SymbolFlags,
  type NodeHandle,
  type Symbol,
} from "../../../ts-runtime/sync.ts";
import type { FactsMap } from "../../model/types.ts";
import {
  declarationEnd,
  hitFromDeclaration,
} from "../declarations/fact-match.ts";
import { resolvedSignatureOf } from "../session/queries.ts";
import { originFileOfAbs, type TscSession } from "../../semantic/session.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import { isAmbiguousPropertySymbol } from "../declarations/resolve.ts";
import { followSymbol, type AliasHit } from "../symbols/aliases.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";

const signatureHits = createSessionMemo(
  () => new WeakMap<FactsMap, Map<string, OriginHit | undefined>>(),
);

const signatureAliases = createSessionMemo(() => new Map<number, AliasHit>());

function hitForHandle(
  session: TscSession,
  factsMap: FactsMap,
  handle: NodeHandle,
  name: string,
): OriginHit | undefined {
  const target = originFileOfAbs(
    session,
    factsMap,
    handle.path,
  );

  if (!target) return undefined;

  const declaration = handle.resolve(session.project);

  if (!declaration) return undefined;

  return hitFromDeclaration(
    session,
    target,
    declaration,
    {
      start: declaration.getStart(),
      end: declarationEnd(declaration),
      name,
    },
  );
}

function hasAmbiguousTarget(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
): boolean {
  const exported = symbol.getExport("export=");

  return (
    isAmbiguousPropertySymbol(
      session,
      factsMap,
      symbol,
    ) ||
    Boolean(
      exported &&
      isAmbiguousPropertySymbol(
        session,
        factsMap,
        exported,
      ),
    )
  );
}

export function signatureHit(
  session: TscSession,
  factsMap: FactsMap,
  call: TsNode,
  name: string,
): OriginHit | undefined {
  if (isCallExpression(call) || isNewExpression(call)) {
    const symbol = session.project.checker.getSymbolAtLocation(call.expression);

    if (
      symbol &&
      hasAmbiguousTarget(
        session,
        factsMap,
        symbol,
      )
    )
      return undefined;

    if (symbol) {
      const followed = followSymbol(
        session,
        symbol,
        signatureAliases(session),
      );

      if (
        followed.flags & SymbolFlags.Variable &&
        !unwrittenSymbol(session, followed)
      )
        return undefined;

      if (
        hasAmbiguousTarget(
          session,
          factsMap,
          followed,
        )
      )
        return undefined;
    }
  }

  const handle = resolvedSignatureOf(session, call)?.declaration;

  if (!handle) return undefined;

  const byFacts = signatureHits(session);
  let hits = byFacts.get(factsMap);

  if (!hits) {
    hits = new Map();
    byFacts.set(factsMap, hits);
  }

  const key = JSON.stringify([handle.path, handle.index, handle.kind, name]);

  if (hits.has(key)) return hits.get(key);

  const hit = hitForHandle(
    session,
    factsMap,
    handle,
    name,
  );

  hits.set(key, hit);

  return hit;
}
