/** Перенумерация меняет только проверенные ссылки в принадлежащем заданию массиве. */
import type { Fact, LibCard } from "../../fact-graph/model/types.ts";
import { factLibraryReferences } from "../../fact-graph/libraries/references.ts";
import type { LibraryRemapping } from "./protocol.ts";

export class ResolutionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResolutionMismatchError";
  }
}

export function remapFactLibraries(
  facts: readonly Fact[],
  libraries: readonly LibCard[],
  remappings: readonly LibraryRemapping[],
): void {
  const references = new Map<number, NonNullable<Fact["lib"]>[]>();
  const changes: { lib: NonNullable<Fact["lib"]>; index: number | null }[] = [];

  for (const [factIndex, index, reference = 0] of remappings) {
    const fact = facts[factIndex];

    if (fact && !references.has(factIndex))
      references.set(factIndex, factLibraryReferences(fact));

    const lib = references.get(factIndex)?.[reference];
    const card = index === null ? undefined : libraries[index];

    if (
      !Number.isSafeInteger(factIndex) ||
      !Number.isSafeInteger(reference) ||
      !lib ||
      (index !== null &&
        (!Number.isSafeInteger(index) ||
          !card ||
          card.pkg !== lib.pkg ||
          card.name !== lib.name))
    )
      throw new ResolutionMismatchError(
        `Invalid semantic library remapping: ${factIndex}/${index}/${reference}`,
      );

    changes.push({ lib, index });
  }

  for (const { lib, index } of changes) {
    if (index === null) delete lib.i;

    else lib.i = index;
  }
}
