/** Выбор локальных объявлений без смешения лексических имён и членов. */
import type { Fact } from "../model/types.ts";
import type { LocalFactIndexes } from "../resolution/fact-index.ts";
import { originTargetOf } from "../resolution/origin.ts";
import type { BindingScope } from "../../lang/javascript/binding-scopes.ts";

type LocalFactIndex = ReturnType<LocalFactIndexes["of"]>;

export function findDecl(
  facts: LocalFactIndex,
  name: string,
  match: (fact: Fact) => boolean,
): Fact | undefined {
  return facts.byName.get(name)?.find(match);
}

export function topLevelDecl(
  facts: LocalFactIndex,
  name: string,
  declKind: NonNullable<Fact["declKind"]>,
): Fact | undefined {
  return findDecl(
    facts,
    name,
    (f) =>
      !f.inFunction &&
      !f.inClass &&
      !f.object &&
      !facts.isMember(f) &&
      f.declKind === declKind,
  );
}

/** Ближайшая видимая область; положение объявления не отменяет hoisting и TDZ. */
export function lexicalDecl(
  facts: LocalFactIndex,
  fact: Fact,
  inType = false,
): Fact | undefined {
  const position = fact.name_start;

  if (position == null) return undefined;

  const space = inType && !facts.valueTypes.has(position) ? "type" : "value";
  let selected: BindingScope | undefined;
  let ambiguous = false;
  let width = Infinity;

  for (const scope of facts.bindings.get(fact.name) ?? []) {
    if (scope.space !== space && scope.space !== "both") continue;

    const declaration = scope.symbol
      ? facts.bySymbol.get(scope.symbol)
      : undefined;

    if (
      declaration &&
      (declaration.object ||
        declaration.importBinding ||
        facts.isMember(declaration))
    )
      continue;

    if (position < scope.start || position >= scope.end) continue;

    const candidateWidth = scope.end - scope.start;

    if (candidateWidth < width) {
      selected = scope;
      width = candidateWidth;
      ambiguous = false;
    }

    else if (candidateWidth === width && selected?.symbol !== scope.symbol) {
      // Перегрузки и повторные объявления одной области уточняет TypeScript.
      ambiguous = true;
    }
  }

  return !ambiguous && selected?.symbol
    ? facts.bySymbol.get(selected.symbol)
    : undefined;
}

export function stampSameFileType(
  fileId: string,
  facts: LocalFactIndex,
  fact: Fact,
): boolean {
  if (fact.role !== "type") return false;

  if (fact.object) return true;

  const decl = lexicalDecl(
    facts,
    fact,
    true,
  );

  if (decl) {
    fact.origin = { file: fileId, symbol: decl.symbol };
    fact.originResolution = { source: "local", target: originTargetOf(decl) };
  }

  return true;
}
