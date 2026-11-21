import {
  SymbolFlags,
  type NodeHandle,
  type Symbol,
} from "../../../ts-runtime/sync.ts";
import { SyntaxKind } from "../../../ts-runtime/ast.ts";
import type { Fact } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";

/** Чтение выбирает getter, запись — setter; обычные свойства сохраняются. */
export function declarationsForAccess(
  symbol: Symbol,
  access: Fact["access"] = "read",
): readonly NodeHandle[] {
  const kind =
    access === "write" ? SyntaxKind.SetAccessor : SyntaxKind.GetAccessor;

  return symbol.declarations.filter(
    (handle) =>
      (handle.kind !== SyntaxKind.GetAccessor &&
        handle.kind !== SyntaxKind.SetAccessor) ||
      handle.kind === kind,
  );
}

/** Обычные перегрузки и слияния деклараций не являются общим свойством union. */
export function hasMultiplePropertyDeclarations(
  session: TscSession,
  symbol: Symbol,
): boolean {
  if (
    !(
      symbol.flags &
      (SymbolFlags.Property |
        SymbolFlags.Method |
        SymbolFlags.Accessor |
        SymbolFlags.Alias)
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
