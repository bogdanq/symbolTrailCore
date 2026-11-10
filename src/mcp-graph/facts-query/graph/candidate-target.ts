/** Выбор известной цели сохраняет идентичность и не повышает достоверность связи. */
import { createHash } from "node:crypto";
import {
  libTargetKey,
  matchLibCard,
  type Fact,
} from "../../../code-index/fact-graph";
import {
  factsFail,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import { factsOf } from "../shared";
import { declarationAt, type CallerPoint } from "./caller-address";

type Candidate = NonNullable<Fact["targetCandidates"]>["targets"][number];

export type CandidateSelection = {
  index: number;
  position?: number;
  target?: string;
};

export function candidateTargetKey(target: Candidate, repo?: string): string {
  const identity =
    target.kind === "library"
      ? [target.kind, libTargetKey(target.lib)]
      : [
          target.kind,
          target.repo ?? repo ?? null,
          target.file,
          target.symbol,
          target.target,
        ];

  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

export function selectCandidateUsage(
  graph: GraphData,
  query: FactsQuery,
  point: CallerPoint,
  candidate: CandidateSelection,
): CallerPoint | { error: ReturnType<typeof factsFail> } {
  const facts = factsOf(graph, point.fileId).filter(
    (fact) =>
      (fact.symbol === query.symbol || fact.name === query.symbol) &&
      (query.line == null || fact.line === query.line) &&
      (candidate.position == null ||
        (fact.call_start ?? fact.name_start) === candidate.position) &&
      fact.targetCandidates != null,
  );

  const [fact] = facts;

  if (!fact || facts.length !== 1)
    return { error: factsFail("Candidate usage is missing or ambiguous") };

  return { ...point, fact, name: fact.name };
}

export function resolveCandidateTarget(
  src: QuerySource,
  graph: GraphData,
  selected: CallerPoint,
  selection: CandidateSelection,
) {
  const choice = selected.fact?.targetCandidates?.targets[selection.index];

  if (!choice) return { error: factsFail("Candidate target is missing") };

  const library =
    choice.kind === "library"
      ? matchLibCard(graph.libs ?? [], choice.lib)
      : undefined;

  if (choice.kind === "library" && !library)
    return {
      error: factsFail("Candidate library card is missing or ambiguous"),
    };

  const key = candidateTargetKey(
    library ? { kind: "library", lib: library } : choice,
    selected.repo,
  );

  if (selection.target != null && selection.target !== key)
    return { error: factsFail("Candidate selection changed") };

  const note = "selected candidate: relation remains possible";

  if (library) return { located: selected, library, note };

  if (choice.kind !== "indexed")
    return {
      error: factsFail("Candidate library card is missing or ambiguous"),
    };

  const located = declarationAt(
    src,
    choice,
    selected.repo,
  );

  return located
    ? { located, selected, note }
    : { error: factsFail("Candidate declaration is missing") };
}
