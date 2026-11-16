import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";

const DECLARATION_SYMBOL_FLAGS =
  SymbolFlags.Function |
  SymbolFlags.Class |
  SymbolFlags.Method |
  SymbolFlags.Accessor |
  SymbolFlags.Interface |
  SymbolFlags.TypeAlias |
  SymbolFlags.TypeParameter |
  SymbolFlags.Enum |
  SymbolFlags.EnumMember;

const FOLLOWABLE_SYMBOL_FLAGS =
  DECLARATION_SYMBOL_FLAGS |
  SymbolFlags.Alias |
  SymbolFlags.Variable |
  SymbolFlags.Property |
  SymbolFlags.Module;

/** Голый variable — follow initializer. Свойство ведёт propertyOrigin. */
export function stampable(symbol: Symbol): boolean {
  return Boolean(symbol.flags & DECLARATION_SYMBOL_FLAGS);
}

export function canFollowSymbol(symbol: Symbol): boolean {
  return Boolean(symbol.flags & FOLLOWABLE_SYMBOL_FLAGS);
}
