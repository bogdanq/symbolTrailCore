/** Происхождение объявленных переменных после окончательного разрешения вызовов. */
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";
import type { Fact, FactsMap } from "../model/types.ts";
import type { LocalFactIndexes } from "./fact-index.ts";

type Targets = {
  factsMap: FactsMap;
  catalog?: Record<string, FactsMap>;
  indexes: LocalFactIndexes;
};

function initializerOrigin(call: Fact | undefined, targets: Targets) {
  const origin = call?.origin;

  if (
    call?.role !== "call" ||
    call.targetCandidates ||
    call.originResolution?.target !== "declaration" ||
    !origin?.symbol
  )
    return;

  const map = origin.repo ? targets.catalog?.[origin.repo] : targets.factsMap;
  const rows = map?.[origin.file]?.facts;

  if (!rows) return;

  const declaration = targets.indexes.of(rows).bySymbol.get(origin.symbol);

  if (
    declaration?.declKind === "function" ||
    declaration?.declKind === "method"
  )
    return origin;
}

export function stampInitializers(
  facts: Fact[],
  scopes: BindingScopes,
  targets: Targets,
): void {
  const declarations = targets.indexes.of(facts).bySymbol;
  let previous: number | undefined;
  let origin: Fact["origin"];

  for (const { symbol, initializerCall } of scopes.bindings) {
    if (!symbol || initializerCall == null) continue;

    // Все имена одного шаблона деструктуризации используют один и тот же вызов.
    if (previous !== initializerCall) {
      previous = initializerCall;
      origin = initializerOrigin(facts[initializerCall], targets);
    }

    if (!origin?.symbol) continue;

    const binding = declarations.get(symbol);

    if (binding?.declKind !== "variable") continue;

    binding.initializedBy = origin.symbol;

    if (origin.repo) binding.initializedByRepo = origin.repo;
  }
}
