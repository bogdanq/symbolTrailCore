/** Неразрешённые цели отделены от уточнения значений локальных this-полей. */
import type { Fact, FactsMap } from "../model/types.ts";

/** Позиция объявления для запроса символа TSC по чтениям и вызовам. */
export const destructuredPositions = new WeakMap<Fact, number>();

export function needsOrigin(fact: Fact): boolean {
  if (fact.role !== "call" && fact.role !== "ref" && fact.role !== "type")
    return false;

  return !fact.origin?.symbol && !fact.lib && !fact.targetCandidates;
}

/** Только TSC может уточнить значение поля, не открывая готовый origin для SCIP. */
export function needsTscOrigin(fact: Fact): boolean {
  return (
    (fact.role === "decl" && !!fact.importBinding && !fact.lib) ||
    needsOrigin(fact) ||
    destructuredPositions.has(fact) ||
    (fact.role === "ref" &&
      fact.access !== "write" &&
      (fact.object === "this" || fact.object?.startsWith("this.") === true) &&
      fact.originResolution?.source === "local" &&
      fact.originResolution.target === "binding")
  );
}

export function hasOriginHoles(factsMap: FactsMap): boolean {
  for (const g of Object.values(factsMap)) {
    for (const fact of g.facts) {
      if (needsTscOrigin(fact)) return true;
    }
  }

  return false;
}

/** extract ставит `overrides` = имя метода; stamp ещё не заменил на symbolOf базы. */
export function hasNameOverrides(factsMap: FactsMap): boolean {
  for (const g of Object.values(factsMap)) {
    for (const fact of g.facts) {
      if (
        fact.role === "decl" &&
        fact.declKind === "method" &&
        fact.overrides != null &&
        fact.overrides === fact.name
      ) {
        return true;
      }
    }
  }

  return false;
}
