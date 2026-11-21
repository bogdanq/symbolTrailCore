/** Локальные методы классов отделены от одноимённых членов типовых контрактов. */
import type { Fact } from "../model/types.ts";
import type { LocalFactIndexes } from "../resolution/fact-index.ts";
import { originTargetOf } from "../resolution/origin.ts";

type LocalFactIndex = ReturnType<LocalFactIndexes["of"]>;

function classOfObject(
  object: string | undefined,
  classes: ReadonlySet<string>,
): string | undefined {
  if (!object) return undefined;

  if (classes.has(object)) return object;

  const dot = object.indexOf(".");
  const head = dot < 0 ? object : object.slice(0, dot);

  return classes.has(head) ? head : undefined;
}

/** Метод и поле задают this класса; стрелки и объекты сохраняют его лексически. */
function classThisOwner(
  facts: LocalFactIndex,
  parent: string | undefined,
): { symbol: string; instance: boolean } | undefined {
  const seen = new Set<string>();

  while (parent && !seen.has(parent)) {
    seen.add(parent);

    const declaration = facts.bySymbol.get(parent);

    if (!declaration) return undefined;

    const owner = declaration.parent;

    if (owner && facts.classSymbols.has(owner)) {
      if (
        declaration.declKind === "method" ||
        declaration.declKind === "variable" ||
        (declaration.declKind === "function" &&
          declaration.signature?.trimEnd().endsWith("=>"))
      )
        return { symbol: owner, instance: declaration.object === "this" };
    }

    if (
      declaration.declKind !== "variable" &&
      declaration.declKind !== "object" &&
      declaration.declKind !== "parameter" &&
      !(
        declaration.declKind === "function" &&
        declaration.signature?.trimEnd().endsWith("=>")
      )
    )
      return undefined;

    parent = declaration.parent;
  }

  return undefined;
}

export function stampThisMember(
  fileId: string,
  facts: LocalFactIndex,
  fact: Fact,
  path: readonly string[] = [],
): boolean {
  if (
    (fact.role !== "ref" && fact.role !== "call") ||
    fact.object !== ["this", ...path].join(".")
  )
    return false;

  const thisOwner = classThisOwner(facts, fact.parent);

  if (!thisOwner) return false;

  let owner = thisOwner.symbol;
  let instance = thisOwner.instance;
  let declaration: Fact | undefined;

  for (const name of [...path, fact.name]) {
    declaration = facts.member(
      owner,
      name,
      instance,
    );

    if (!declaration) return false;

    owner = declaration.symbol;
    instance = false;
  }

  if (!declaration) return false;

  if (fact.role === "call" && declaration.declKind === "variable") {
    fact.binding = { file: fileId, symbol: declaration.symbol };

    return false;
  }

  fact.origin = { file: fileId, symbol: declaration.symbol };

  fact.originResolution = {
    source: "local",
    target: originTargetOf(declaration),
  };

  fact.likely = "this-class";

  // Чтение поля сохраняет локальную цель как fallback, но значение уточняет TSC.
  return !(
    fact.role === "ref" &&
    fact.access !== "write" &&
    declaration.declKind === "variable"
  );
}

export function stampThisClassLikely(
  fact: Fact,
  classes: ReadonlySet<string>,
): void {
  if (
    (fact.isNew && classes.has(fact.name)) ||
    classOfObject(fact.object, classes) != null
  ) {
    fact.likely = "this-class";
  }
}
