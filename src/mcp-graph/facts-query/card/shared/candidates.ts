/** Карточки получают готовые секции связей через общий сборщик и шаблон. */
import type { QuerySource } from "../../../types.ts";
import type { RepoSection } from "./repo.ts";
import { cardLines } from "./template.ts";
import { loadCandidateGroups, type CandidateSite } from "./candidates/model.ts";
import { candidatesTemplate } from "./candidates/template.ts";

export function candidateSections(
  src: QuerySource,
  sites: readonly CandidateSite[],
): RepoSection[] {
  return loadCandidateGroups(src, sites).map((group) => ({
    lines: cardLines(...candidatesTemplate.render(group)),
  }));
}
