import type { Fact, LibCard } from "../../fact-graph/model/types.ts";
import {
  libCardKey,
  matchLibCard,
  matchingLibCards,
  factLibraryReferences,
} from "../../fact-graph/libraries/references.ts";
import type { LibraryRemapping } from "./protocol.ts";

export function selectJobLibraries(
  facts: readonly Fact[],
  cards: readonly LibCard[],
) {
  const libs: LibCard[] = [];
  const indexes = new Map<string, number>();
  const libRemap: LibraryRemapping[] = [];

  function include(card: LibCard): number {
    const key = libCardKey(card);
    const existing = indexes.get(key);

    if (existing !== undefined) return existing;

    const index = libs.length;
    indexes.set(key, index);
    libs.push(card);

    return index;
  }

  for (const [factIndex, fact] of facts.entries()) {
    const references = factLibraryReferences(fact);

    for (const [reference, lib] of references.entries()) {
      const card = matchLibCard(cards, lib);

      if (!card) {
        // Контекст неоднозначности нужен и после сокращения реестра для worker.
        for (const possible of matchingLibCards(cards, lib)) include(possible);
      }

      const index = card ? include(card) : null;

      libRemap.push(
        fact.lib && reference === 0
          ? [factIndex, index]
          : [factIndex, index, reference],
      );
    }
  }

  return { libs, libRemap };
}
