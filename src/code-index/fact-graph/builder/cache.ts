/** Копирование сырых фактов и перенос разрешённого seed с сохранением библиотечных карточек. */
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import { libCards, rebindLibReference } from "../libraries/cards.ts";
import { factLibraryReferences } from "../libraries/references.ts";

export function copyFact(fact: Fact): Fact {
  const copy = { ...fact };

  if (fact.args) copy.args = fact.args.slice();

  if (fact.origin) copy.origin = { ...fact.origin };

  if (fact.binding) copy.binding = { ...fact.binding };

  if (fact.importBinding) copy.importBinding = { ...fact.importBinding };

  if (fact.originResolution)
    copy.originResolution = { ...fact.originResolution };

  if (fact.lib) copy.lib = { ...fact.lib };

  if (fact.targetCandidates) {
    copy.targetCandidates = {
      ...fact.targetCandidates,
      targets: fact.targetCandidates.targets.map((target) =>
        target.kind === "library"
          ? { ...target, lib: { ...target.lib } }
          : { ...target },
      ),
    };
  }

  return copy;
}

export function mergeSeedFacts(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  seed: FactsMap | undefined,
  extractOnly: ReadonlySet<string> | undefined,
): void {
  if (!seed) return;

  const libs = libCards(seed);

  for (const [id, group] of Object.entries(seed)) {
    if (!fileMap[id]) continue;

    if (extractOnly?.has(id)) continue;

    factsMap[id] = {
      facts: group.facts.map((fact) => {
        const copy = copyFact(fact);

        for (const key of Object.keys(copy) as (keyof Fact)[]) {
          if (copy[key] === undefined) delete (copy as Partial<Fact>)[key];
        }

        for (const reference of factLibraryReferences(copy)) {
          rebindLibReference(
            factsMap,
            libs,
            reference,
          );
        }

        return copy;
      }),
    };
  }
}
