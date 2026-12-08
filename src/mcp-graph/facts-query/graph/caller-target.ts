/** Точная цель выбранного использования для карточки context. */
import {
  matchLibCard,
  type Fact,
  type LibCard,
} from "../../../code-index/fact-graph";
import { asIndex } from "../../load";
import {
  factsFail,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import { locatePoint, type Located } from "../locate";
import { graphForRow } from "../shared";
import { declarationAt, type CallerPoint } from "./caller-address";
import { selectUsage } from "./caller-usage";
import {
  resolveCandidateTarget,
  selectCandidateUsage,
  type CandidateSelection,
} from "./candidate-target";

export type { CandidateSelection } from "./candidate-target";

type CallerTarget =
  | {
      located: CallerPoint;
      library?: LibCard;
      selected?: CallerPoint;
      note?: string;
      choices?: CallerPoint;
    }
  | { error: Extract<Located, { error: unknown }>["error"] };

export function callerTarget(
  src: QuerySource,
  query: FactsQuery,
  candidate?: CandidateSelection,
): CallerTarget {
  const initial = locatePoint(src, query);

  if ("error" in initial) return initial;

  const graph = graphForRow(asIndex(src), {
    file: initial.fileId,
    repo: initial.repo,
  });

  const selected = candidate
    ? selectCandidateUsage(
        graph,
        query,
        initial,
        candidate,
      )
    : selectUsage(
        src,
        graph,
        query,
        initial,
      );

  if ("error" in selected) return selected;

  const fact = selected.fact;

  if (!fact || fact.role === "decl") return { located: selected };

  if (candidate)
    return resolveCandidateTarget(
      src,
      graph,
      selected,
      candidate,
    );

  if (fact.targetCandidates && !fact.origin?.symbol && !fact.lib)
    return { located: selected, choices: selected };

  return resolveUsageTarget(
    src,
    graph,
    selected,
    fact,
  );
}

function resolveUsageTarget(
  src: QuerySource,
  graph: GraphData,
  selected: CallerPoint,
  fact: Fact,
): CallerTarget {
  const library = fact.lib && matchLibCard(graph.libs ?? [], fact.lib);
  const target = fact.origin ?? (!fact.lib ? fact.binding : undefined);

  if (target?.symbol) {
    const declaration = declarationAt(
      src,
      target,
      selected.repo,
    );

    if (!declaration)
      return {
        error: factsFail(
          `Объявление цели отсутствует в индексе: ${target.symbol}`,
        ),
      };

    return {
      located: declaration,
      selected,
    };
  }

  if (fact.lib) {
    if (!library)
      return {
        error: factsFail(
          `Библиотечная цель неоднозначна или отсутствует: ${fact.lib.pkg} · ${fact.lib.name}`,
        ),
      };

    return { located: selected, library };
  }

  return {
    located: selected,
    note: "unresolved target: цель выбранного использования не разрешена",
  };
}
