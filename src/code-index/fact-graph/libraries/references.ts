/** Ссылки фактов и кандидатов на полную идентичность библиотечной карточки. */
import type { Fact, LibCard } from "../model/types.ts";

export type LibRef = { pkg: string; name: string; i?: number };

export function libCardKey(card: LibCard): string {
  return [
    card.pkg,
    card.name,
    card.signature ?? "",
    card.version ?? "",
    card.symbol ?? "",
  ].join("\0");
}

/** Известное объявление объединяет перегрузки; legacy-карточки различаются подписью. */
export function libTargetKey(card: LibCard): string {
  return libCardKey(card.symbol ? { ...card, signature: undefined } : card);
}

/** Возвращает исходные ссылки для согласованного переноса индексов карточек. */
export function factLibraryReferences(fact: Fact): NonNullable<Fact["lib"]>[] {
  const references = fact.lib ? [fact.lib] : [];

  for (const candidate of fact.targetCandidates?.targets ?? []) {
    if (candidate.kind === "library") references.push(candidate.lib);
  }

  return references;
}

export function matchingLibCards(
  cards: readonly LibCard[],
  reference: LibRef,
): LibCard[] {
  return cards.filter(
    (card) => card.pkg === reference.pkg && card.name === reference.name,
  );
}

/**
 * Карточка по `i`, если `pkg` и `name` совпали.
 * Иначе единственная карточка с тем же `pkg` и `name`.
 */
export function matchLibCard(
  libs: readonly LibCard[],
  ref: LibRef,
): LibCard | undefined {
  const atIndex = ref.i != null ? libs[ref.i] : undefined;

  if (atIndex && atIndex.pkg === ref.pkg && atIndex.name === ref.name)
    return atIndex;

  const matches = matchingLibCards(libs, ref);

  return matches.length === 1 ? matches[0] : undefined;
}
