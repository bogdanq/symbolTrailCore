/** Представление кандидатов на цель. */
import { formatCardCall } from "../../../../card-call.ts";
import { oneLine, libSourceText } from "../lines.ts";
import type { CardTemplate } from "../template.ts";
import type { CandidateGroup, CandidateItem } from "./model.ts";

function candidateItemLines(item: CandidateItem): string[] {
  const target = item.target;

  const label =
    target.kind === "library"
      ? libSourceText({ lib: target.lib })
      : `${oneLine(target.name)} ${target.location} · ${target.category}${target.repo ? ` repo ${target.repo}` : ""}`;

  const args = { ...item.open, direction: "incoming" };

  return [` ${label}`, `  open ${formatCardCall("context", args)}`];
}

export const candidatesTemplate: CardTemplate<CandidateGroup> = {
  render: (group) => [
    `candidates ${group.items.length} · ${group.reason} · ${group.complete ? "complete" : "partial"} · ${group.location}${group.repo ? ` repo ${group.repo}` : ""} ${oneLine(group.name)}`,
    group.items.flatMap(candidateItemLines),
  ],
};
