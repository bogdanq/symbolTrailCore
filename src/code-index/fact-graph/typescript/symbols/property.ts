import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { FactsMap } from "../../model/types.ts";
import { originFileOfAbs, type TscSession } from "../../semantic/session.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";
import { propertyOrigin } from "../properties/values.ts";
import { unwrittenSymbol } from "./writes.ts";
import type { SymbolOrigin } from "./resolve.ts";

/** Переходы по значениям не подменяют привязку и прекращаются при записи или цикле. */
function propertyValue(session: TscSession, start: Symbol): Symbol | undefined {
  const visited = new Set<number>();
  let current = start;

  while (true) {
    if (visited.has(current.id) || !unwrittenSymbol(session, current))
      return undefined;

    visited.add(current.id);
    const next = propertyOrigin(session, current);

    if (!next) return current === start ? undefined : current;

    if (!(next.flags & SymbolFlags.Property)) return next;

    current = next;
  }
}

export function propertySymbolOrigin(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  followPropertyValues: boolean,
): SymbolOrigin {
  const value = followPropertyValues
    ? propertyValue(session, symbol)
    : undefined;

  if (value) {
    const hit = hitFromSymbol(
      session,
      factsMap,
      value,
    );

    const declaration = value.valueDeclaration ?? value.declarations[0];

    if (
      hit ||
      (declaration &&
        !originFileOfAbs(
          session,
          factsMap,
          declaration.path,
        ))
    )
      return { symbol: value, hit };
  }

  const own = hitFromSymbol(
    session,
    factsMap,
    symbol,
  );

  return { symbol, hit: own };
}
