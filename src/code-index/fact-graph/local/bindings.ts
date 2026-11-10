/** Лексические binding: локальные чтения, захваты и рекурсивные вызовы. */
import type { Fact } from "../model/types.ts";
import type { LocalFactIndexes } from "../resolution/fact-index.ts";
import { originTargetOf } from "../resolution/origin.ts";
import { lexicalDecl } from "./declarations.ts";

type LocalFactIndex = ReturnType<LocalFactIndexes["of"]>;

/** Внутреннее имя выражения и его затенение разрешает компилятор по точной позиции. */
export function hasSelfNameScope(facts: LocalFactIndex, fact: Fact): boolean {
  if (fact.object) return false;

  let declaration = facts.bySymbol.get(fact.parent ?? "");
  const seen = new Set<string>();

  while (declaration && !seen.has(declaration.symbol)) {
    seen.add(declaration.symbol);

    if (facts.selfName(declaration) === fact.name) return true;

    declaration = facts.bySymbol.get(declaration.parent ?? "");
  }

  return false;
}

export function stampBareName(
  fileId: string,
  facts: LocalFactIndex,
  fact: Fact,
): boolean {
  if (fact.object) return false;

  const decl = lexicalDecl(facts, fact);

  // Значение вызываемой переменной и new-параметра уточняет TypeScript.
  if (fact.role === "call" && (decl?.declKind === "variable" || fact.isNew))
    return false;

  if (!decl) return false;

  fact.origin = { file: fileId, symbol: decl.symbol };
  fact.originResolution = { source: "local", target: originTargetOf(decl) };

  return true;
}
