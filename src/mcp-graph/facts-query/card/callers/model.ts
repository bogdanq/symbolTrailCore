/** Сбор данных карточки callers без форматирования её представления. */
import type { Fact, LibCard } from "../../../../code-index/fact-graph";
import { asIndex } from "../../../load.ts";
import { queryCallers } from "../../graph/callers.ts";
import { graphForRow, isTestFile } from "../../shared.ts";
import type {
  FactPoint,
  FactSite,
  FactsEnvelope,
  QuerySource,
} from "../../../types.ts";
import { errorCard } from "../shared/index.ts";
import type { CallersArgs } from "./args.ts";
import { repoFileKey } from "../shared/repo.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { selectedCandidate } from "../shared/candidate-selection.ts";

function fileKeyCount(sites: FactSite[]): number {
  const keys = new Set<string>();

  for (const site of sites) keys.add(repoFileKey(site));

  return keys.size;
}

export type CallerModel = {
  of: FactPoint;
  declKind?: Fact["declKind"];
  library?: LibCard;
  metric: NonNullable<FactsEnvelope["metric"]>;
  sites: FactSite[];
  possible: FactSite[];
  choices?: FactSite;
  notes: string[];
  tests: Set<FactSite>;
  total: number;
  files: number;
  byFileCalls: Map<string, number>;
  similar?: FactsEnvelope["similar"];
  git?: FactsEnvelope["git"];
  issue?: FactsEnvelope["issue"];
};

export function loadCallerModel(
  src: QuerySource,
  args: CallersArgs,
): { error: string } | CallerModel {
  const envelopes = queryCallers(
    src,
    {
      file: args.file,
      symbol: args.symbol,
      line: args.line,
      repo: args.repo,
      include: ["git", "issue", "similar"],
    },
    selectedCandidate(args.more),
  );

  if ("error" in envelopes) {
    return {
      error: errorCard(
        envelopes.error.error ?? "Нет точки",
        envelopes.error.hits,
      ),
    };
  }

  const {
    declKind,
    library,
    of,
    sites,
    possible,
    choices,
    notes,
    metric,
    similar,
    git,
    issue,
  } = envelopes;

  const index = asIndex(src);
  const tests = new Set<FactSite>();
  const byFileCalls = new Map<string, number>();

  for (const site of sites) {
    if (isTestFile(graphForRow(index, site), site.file)) tests.add(site);

    else if (site.role === "call") {
      const key = repoFileKey(site);
      byFileCalls.set(key, (byFileCalls.get(key) ?? 0) + 1);
    }
  }

  return {
    of,
    ...(declKind ? { declKind } : {}),
    ...(library ? { library } : {}),
    metric,
    sites: orderedPlaces(sites),
    possible: orderedPlaces(possible),
    ...(choices ? { choices } : {}),
    notes,
    tests,
    total: sites.length,
    files: fileKeyCount(sites),
    byFileCalls,
    ...(similar ? { similar } : {}),
    ...(git ? { git } : {}),
    ...(issue ? { issue } : {}),
  };
}
