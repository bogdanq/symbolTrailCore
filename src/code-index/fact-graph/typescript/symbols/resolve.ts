import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { FactsMap } from "../../model/types.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { followSymbol, type AliasHit } from "./aliases.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";
import { assignmentValue } from "../declarations/assignment-value.ts";
import { unwrittenSymbol } from "./writes.ts";
import { canFollowSymbol, stampable } from "./kinds.ts";
import { propertySymbolOrigin } from "./property.ts";
import { declarationsForAccess } from "../declarations/property-symbol.ts";
import { hitForHandle } from "../declarations/handle.ts";

export type SymbolOrigin = { symbol: Symbol; hit?: OriginHit };

function resolvedSymbolOrigin(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  followPropertyValues: boolean,
): SymbolOrigin | undefined {
  if (symbol.flags & SymbolFlags.Accessor) {
    const handle = declarationsForAccess(
      symbol,
      followPropertyValues ? "read" : "write",
    )[0];

    if (!handle) return undefined;

    return {
      symbol,
      hit: hitForHandle(
        session,
        factsMap,
        symbol,
        handle,
      ),
    };
  }

  if (!followPropertyValues) {
    const handle = symbol.valueDeclaration ?? symbol.declarations[0];
    const declaration = handle?.resolve(session.project);

    if (declaration && assignmentValue(declaration)) {
      const binding = hitFromSymbol(
        session,
        factsMap,
        symbol,
      );

      return {
        symbol,
        hit: binding?.target === "binding" ? binding : undefined,
      };
    }
  }

  if (
    (symbol.flags & SymbolFlags.Assignment &&
      symbol.flags & SymbolFlags.Alias) ||
    stampable(symbol)
  ) {
    return {
      symbol,
      hit: hitFromSymbol(
        session,
        factsMap,
        symbol,
      ),
    };
  }

  if (
    symbol.flags & SymbolFlags.Module &&
    !(symbol.flags & SymbolFlags.Property)
  )
    return { symbol };

  if (symbol.flags & SymbolFlags.Property) {
    return propertySymbolOrigin(
      session,
      factsMap,
      symbol,
      followPropertyValues,
    );
  }

  if (!(symbol.flags & SymbolFlags.Variable)) return undefined;

  const variable = hitFromSymbol(
    session,
    factsMap,
    symbol,
  );

  return {
    symbol,
    hit:
      variable?.target === "binding" ||
      variable?.target === "contract" ||
      unwrittenSymbol(session, symbol)
        ? variable
        : undefined,
  };
}

export function interpretSymbol(
  session: TscSession,
  factsMap: FactsMap,
  raw: Symbol | undefined,
  memo: Map<number, AliasHit>,
  followPropertyValues: boolean,
): SymbolOrigin | undefined {
  if (!raw || !canFollowSymbol(raw)) return undefined;

  const symbol = followSymbol(
    session,
    raw,
    memo,
  );

  return resolvedSymbolOrigin(
    session,
    factsMap,
    symbol,
    followPropertyValues,
  );
}
