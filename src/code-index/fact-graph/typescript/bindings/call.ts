/** Точная привязка вызываемой переменной или свойства до перехода по его значению. */
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";

function bindingOf(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
): Fact["binding"] {
  const hit = hitFromSymbol(
    session,
    factsMap,
    symbol,
  );

  if (hit?.target !== "binding" || !hit.symbol) return undefined;

  return {
    file: hit.file,
    symbol: hit.symbol,
    ...(hit.repo ? { repo: hit.repo } : {}),
  };
}

export function stampCallBinding(
  session: TscSession,
  factsMap: FactsMap,
  fact: Fact,
  raw: Symbol,
  cache: Map<number, Fact["binding"]>,
): void {
  if (fact.role !== "call" || fact.binding) return;

  if (!cache.has(raw.id)) {
    // CommonJS Alias сохраняет локальное VariableDeclaration: оно и есть binding.
    const hasBindingDeclaration =
      raw.flags &
      (SymbolFlags.Variable | SymbolFlags.Property | SymbolFlags.Alias);

    let binding = hasBindingDeclaration
      ? bindingOf(
          session,
          factsMap,
          raw,
        )
      : undefined;

    if (!binding && raw.flags & SymbolFlags.Alias) {
      const symbol = session.project.checker.getAliasedSymbol(raw);

      if (symbol.flags & (SymbolFlags.Variable | SymbolFlags.Property)) {
        binding = bindingOf(
          session,
          factsMap,
          symbol,
        );
      }
    }

    cache.set(raw.id, binding);
  }

  const binding = cache.get(raw.id);

  if (binding) fact.binding = { ...binding };
}
