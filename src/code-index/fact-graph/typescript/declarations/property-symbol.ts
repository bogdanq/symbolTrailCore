import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { TscSession } from "../../semantic/session.ts";

/** Обычные перегрузки и слияния деклараций не являются общим свойством union. */
export function hasMultiplePropertyDeclarations(
  session: TscSession,
  symbol: Symbol,
): boolean {
  if (
    !(
      symbol.flags &
      (SymbolFlags.Property | SymbolFlags.Method | SymbolFlags.Alias)
    ) ||
    symbol.declarations.length < 2
  )
    return false;

  if (symbol.flags & SymbolFlags.Assignment) return true;

  return Boolean(
    symbol.flags & SymbolFlags.Transient &&
    session.project.checker.getRootSymbols(symbol).length > 1,
  );
}
