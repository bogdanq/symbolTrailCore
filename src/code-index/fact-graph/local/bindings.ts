/** Лексические binding: локальные чтения, захваты и рекурсивные вызовы. */
import type { Fact } from "../model/types.ts";
import type { LocalFactIndexes } from "../resolution/fact-index.ts";
import { originTargetOf } from "../resolution/origin.ts";
import { destructuredPositions } from "../resolution/holes.ts";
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

  if (!decl || fact.isNew) return false;

  // Прямой вызов начинается с имени, JSX-тег — со знака <.
  if (
    ((fact.role === "ref" && fact.access === "read") ||
      (fact.role === "call" && fact.call_start === fact.name_start)) &&
    decl.span_start != null &&
    facts.destructured.has(decl.symbol)
  )
    destructuredPositions.set(fact, decl.span_start);

  // Цель вызова переменной и её binding по-прежнему определяет TypeScript.
  if (fact.role === "call" && decl.declKind === "variable") return false;

  fact.origin = { file: fileId, symbol: decl.symbol };
  fact.originResolution = { source: "local", target: originTargetOf(decl) };

  return true;
}
