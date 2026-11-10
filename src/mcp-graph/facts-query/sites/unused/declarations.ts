/** Исключения объявлений из каталога неиспользуемого кода. */
import type { Fact } from "../../../../code-index/fact-graph";

const ANONYMOUS_DECL_KINDS = new Set<Fact["declKind"]>([
  "function",
  "class",
  "type",
  "object",
]);

/** Стрелка без имени, поле `type Foo = { x }`, constructor. Параметр и поле класса остаются. */
function isSkipped(fact: Fact, parentKind?: Fact["declKind"]): boolean {
  if (fact.role !== "decl") return false;

  if (fact.declKind === "method" && fact.name === "constructor") return true;

  if (
    fact.name === "anonymous" &&
    fact.declKind &&
    ANONYMOUS_DECL_KINDS.has(fact.declKind)
  ) {
    return true;
  }

  return fact.declKind === "variable" && !!fact.parent && parentKind === "type";
}

export function isUnusedSkipped(fact: Fact, facts: readonly Fact[]): boolean {
  const parent =
    fact.role === "decl" && fact.declKind === "variable" && fact.parent
      ? facts.find(
          (candidate) =>
            candidate.role === "decl" && candidate.symbol === fact.parent,
        )
      : undefined;

  return isSkipped(fact, parent?.declKind);
}

/** Родители индексируются один раз для всего файла. */
export function unusedDeclarationFilter(
  facts: readonly Fact[],
): (fact: Fact) => boolean {
  const kinds = new Map<string, Fact["declKind"]>();

  for (const fact of facts) {
    if (fact.role === "decl" && !kinds.has(fact.symbol))
      kinds.set(fact.symbol, fact.declKind);
  }

  return (fact) =>
    fact.role === "decl" && !isSkipped(fact, kinds.get(fact.parent ?? ""));
}
