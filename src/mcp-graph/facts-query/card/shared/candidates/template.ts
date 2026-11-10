/** Единое представление известных целей и возможных обратных связей. */
import { formatCardCall } from "../../../../card-call.ts";
import type { FactSite, QuerySource } from "../../../../types.ts";
import { columnOf, formatLoc } from "../column.ts";
import { oneLine, libSourceText } from "../lines.ts";
import type { CardTemplate } from "../template.ts";
import type { CandidateGroup, CandidateItem } from "./model.ts";

function candidateItemLines(item: CandidateItem): string[] {
  const target = item.target;

  const label =
    target.kind === "library"
      ? libSourceText({ lib: target.lib })
      : `${oneLine(target.name)} ${target.location} · ${target.category}${target.repo ? ` repo ${target.repo}` : ""}`;

  return [`  ${label}`, `    open ${formatCardCall("callers", item.open)}`];
}

export const candidatesTemplate: CardTemplate<CandidateGroup> = {
  render: (group) => [
    `candidates ${group.items.length} · ${group.reason} · ${group.complete ? "complete" : "partial"} · ${group.location}${group.repo ? ` repo ${group.repo}` : ""} ${oneLine(group.name)}`,
    group.items.flatMap(candidateItemLines),
  ],
};

export function possibleUsageLines(
  src: QuerySource,
  sites: readonly FactSite[],
): string[] {
  return sites.map(
    (site) =>
      `  possible ${formatLoc(
        site.file,
        site.line ?? "?",
        columnOf(src, site),
      )}${site.repo ? ` repo ${site.repo}` : ""} ${site.referenceKind === "property-key" ? "key" : site.role} ${oneLine(site.name)} · ${site.targetCandidates?.reason ?? "candidate"}${site.targetCandidates?.complete === false ? " · partial" : ""}`,
  );
}
