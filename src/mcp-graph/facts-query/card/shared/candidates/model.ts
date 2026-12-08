/** Адреса кандидатов загружаются пакетом до построения представления. */
import type { QuerySource, SearchHit } from "../../../../types.ts";
import { prefetchDeclarations } from "../../../../store";
import { candidateTargetKey } from "../../../graph/candidate-target.ts";
import { candidateMore } from "../candidate-selection.ts";
import { columnOf, formatLoc } from "../column.ts";
import { indexedDeclaration } from "../source.ts";
import type { ContextArgs } from "../../context/args.ts";

export type CandidateSite = Omit<
  Pick<
    SearchHit,
    | "file"
    | "line"
    | "name"
    | "symbol"
    | "repo"
    | "name_start"
    | "call_start"
    | "targetCandidates"
  >,
  "line"
> & { line?: number };

type Target = NonNullable<CandidateSite["targetCandidates"]>["targets"][number];

export type CandidateItem = {
  open: ContextArgs;
  target:
    | {
        kind: "indexed";
        name: string;
        location: string;
        category: string;
        repo?: string;
      }
    | Extract<Target, { kind: "library" }>;
};

export type CandidateGroup = {
  name: string;
  location: string;
  repo?: string;
  reason: NonNullable<CandidateSite["targetCandidates"]>["reason"];
  complete: boolean;
  items: CandidateItem[];
};

function candidateItem(
  src: QuerySource,
  site: CandidateSite,
  target: Target,
  index: number,
): CandidateItem {
  const open: ContextArgs = {
    file: site.file,
    symbol: site.symbol ?? site.name,
    line: site.line,
    ...(site.repo ? { repo: site.repo } : {}),
    more: candidateMore({
      index,
      position: site.call_start ?? site.name_start,
      target: candidateTargetKey(target, site.repo),
    }),
  };

  if (target.kind === "library") return { open, target };

  const address = { ...target, repo: target.repo ?? site.repo };
  const definition = indexedDeclaration(src, address);

  return {
    open,
    target: {
      kind: "indexed",
      name: definition?.fact.name ?? target.symbol,
      location: formatLoc(target.file, definition?.fact.line ?? "?"),
      category: target.target,
      repo: address.repo,
    },
  };
}

export function loadCandidateGroups(
  src: QuerySource,
  sites: readonly CandidateSite[],
): CandidateGroup[] {
  prefetchDeclarations(
    src,
    sites.flatMap((site) =>
      (site.targetCandidates?.targets ?? []).flatMap((target) =>
        target.kind === "indexed"
          ? [{ ...target, repo: target.repo ?? site.repo }]
          : [],
      ),
    ),
  );

  return sites.flatMap((site) => {
    const candidates = site.targetCandidates;

    if (!candidates) return [];

    return [
      {
        name: site.name,
        location: formatLoc(
          site.file,
          site.line ?? "?",
          columnOf(src, site),
        ),
        repo: site.repo,
        reason: candidates.reason,
        complete: candidates.complete,
        items: candidates.targets.map((target, index) =>
          candidateItem(
            src,
            site,
            target,
            index,
          ),
        ),
      },
    ];
  });
}
