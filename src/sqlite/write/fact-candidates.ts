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
  previous?: readonly string[],
): void {
  const targets = fact.targetCandidates?.targets ?? [];

  if (targets.length === 0 && !previous?.length) return;

  const ids = targets.map((target) =>
    candidateId(
      writers,
      repo,
      target,
      resolveLib,
    ),
  );

  if (
    previous &&
    previous.length === ids.length &&
    ids.every((id, index) => id.toString() === previous[index])
  )
    return;

  if (previous?.length) writers.deleteCandidates.run(factId);

  for (const [order, id] of ids.entries()) {
    writers.insertCandidate.run(
      factId,
      order,
      id,
    );
  }
}

function candidateId(
  writers: Writers,
  repo: string,
  target: NonNullable<Fact["targetCandidates"]>["targets"][number],
  resolveLib: (fact: Pick<Fact, "lib">) => bigint | null,
): bigint {
  if (target.kind === "indexed")
    return writers.candidateTargets.indexed(target, repo);

  const library = resolveLib({ lib: target.lib });

  if (library == null) {
    throw new FactValidationError(
      `Не найдена карточка библиотечного кандидата: ${target.lib.pkg} · ${target.lib.name}`,
    );
  }

  return writers.candidateTargets.library(library);
}
