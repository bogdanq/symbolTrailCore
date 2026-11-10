import { type Node as TsNode } from "../../../ts-runtime/ast.ts";
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { TscSession } from "../../semantic/session.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";
import { hasMultiplePropertyDeclarations } from "./property-symbol.ts";

export function assignedSymbol(
  session: TscSession,
  value: TsNode,
): Symbol | undefined {
  const checker = session.project.checker;
  const raw = checker.getSymbolAtLocation(value);

  if (
    !raw ||
    hasMultiplePropertyDeclarations(session, raw) ||
    !unwrittenSymbol(session, raw)
  )
    return undefined;

  const referenced =
    raw.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(raw) : raw;

  return checker.isUnknownSymbol(referenced) ||
    !unwrittenSymbol(session, referenced)
    ? undefined
    : referenced;
}
