/** Прямое использование импорта сохраняет его локальное объявление до перехода к цели. */
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import { hitFromSymbol } from "../declarations/resolve.ts";

export function stampImportBinding(
  session: TscSession,
  factsMap: FactsMap,
  fact: Fact,
  raw: Symbol,
  cache: Map<number, Fact["binding"]>,
): void {
  if (fact.role === "decl" || !(raw.flags & SymbolFlags.Alias)) return;

  if (!cache.has(raw.id)) {
    const hit = hitFromSymbol(
      session,
      factsMap,
      raw,
    );

    const targetFacts = hit?.repo ? session.world?.facts[hit.repo] : factsMap;

    const declaration =
      hit &&
      targetFacts?.[hit.file]?.facts.find(
        (candidate) => candidate.symbol === hit.symbol,
      );

    cache.set(
      raw.id,
      declaration?.importBinding && hit
        ? {
            file: hit.file,
            symbol: hit.symbol,
            ...(hit.repo ? { repo: hit.repo } : {}),
          }
        : undefined,
    );
  }

  const binding = cache.get(raw.id);

  if (binding) fact.binding = { ...binding };
}
