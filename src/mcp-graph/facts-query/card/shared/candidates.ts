/** Карточки получают готовые секции связей через общий сборщик и шаблон. */
import type { FactSite, QuerySource } from "../../../types.ts";
import type { RepoSection } from "./repo.ts";
import { cardLines } from "./template.ts";
import { loadCandidateGroups, type CandidateSite } from "./candidates/model.ts";
import {
  candidatesTemplate,
  possibleUsageLines,
} from "./candidates/template.ts";

export function candidateSections(
  src: QuerySource,
  sites: readonly CandidateSite[],
): RepoSection[] {
  return loadCandidateGroups(src, sites).map((group) => ({
    lines: cardLines(...candidatesTemplate.render(group)),
  }));
}

export function possibleUsageSections(
  src: QuerySource,
  sites: readonly FactSite[],
  summary?: { label: "callers" | "usages"; total: number },
): RepoSection[] {
  if ((summary?.total ?? sites.length) === 0) return [];

  return [
    {
      lines: [
        ...(summary ? [`possible ${summary.label} ${summary.total}`] : []),
        ...possibleUsageLines(src, sites),
      ],
    },
  ];
}
