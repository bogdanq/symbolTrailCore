/** Кандидаты принадлежат одному факту и заменяются вместе с его разрешением. */
import type { Fact } from "../../code-index/fact-graph";
import type { Writers } from "./writers";
import { FactValidationError } from "../errors";

export function writeFactCandidates(
  writers: Writers,
  factId: number | bigint,
  repo: string,
  fact: Fact,
  resolveLib: (fact: Pick<Fact, "lib">) => bigint | null,
): void {
  for (const [order, target] of fact.targetCandidates?.targets.entries() ??
    []) {
    if (target.kind === "indexed") {
      writers.insertCandidate.run(
        factId,
        order,
        writers.candidateTargets.indexed(target, repo),
      );
    }

    else {
      const library = resolveLib({ lib: target.lib });

      if (library == null) {
        throw new FactValidationError(
          `Не найдена карточка библиотечного кандидата: ${target.lib.pkg} · ${target.lib.name}`,
        );
      }

      writers.insertCandidate.run(
        factId,
        order,
        writers.candidateTargets.library(library),
      );
    }
  }
}
