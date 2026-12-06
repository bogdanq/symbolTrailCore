/** Выбор точного использования без смешения целей одного имени. */
import {
  libTargetKey,
  matchLibCard,
  type Fact,
} from "../../../code-index/fact-graph";
import { factsByName } from "../../store";
import {
  factsFail,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import type { Located } from "../locate";
import { factsOf, hitFromFact } from "../shared";
import { declarationAt, type CallerPoint } from "./caller-address";

type Point = CallerPoint;

function usageKey(graph: GraphData, fact: Fact): string {
  const target = fact.origin;

  if (target?.symbol)
    return JSON.stringify([
      target.repo ?? graph.repo ?? graph.sql?.repo,
      target.file,
      target.symbol,
    ]);

  const library = fact.lib && matchLibCard(graph.libs ?? [], fact.lib);

  if (library) return `lib:${libTargetKey(library)}`;

  if (fact.binding)
    return JSON.stringify([
      fact.binding.repo ?? graph.repo ?? graph.sql?.repo,
      fact.binding.file,
      fact.binding.symbol,
    ]);

  return JSON.stringify([
    fact.role,
    fact.symbol,
    fact.line,
    fact.name_start,
    fact.call_start,
  ]);
}

function usageHit(
  src: QuerySource,
  graph: GraphData,
  point: Point,
  fact: Fact,
) {
  const target = fact.origin ?? (!fact.lib ? fact.binding : undefined);

  if (target?.symbol) {
    const resolved = declarationAt(
      src,
      target,
      point.repo,
    );

    const declaration = resolved?.fact;

    if (declaration)
      return hitFromFact(
        target.file,
        declaration,
        resolved?.repo,
      );
  }

  const hit = hitFromFact(
    point.fileId,
    fact,
    point.repo,
  );

  const card = fact.lib && matchLibCard(graph.libs ?? [], fact.lib);

  if (card)
    hit.name = `${hit.name} (${card.pkg}${card.signature ? ` · ${card.signature}` : ""})`;

  return hit;
}

/** Короткое имя на строке ключа может совпадать с именем, выведенным для стрелки. */
function keyBeforeArrow(
  graph: GraphData,
  file: string,
  declaration: Fact,
): Fact | undefined {
  const start = declaration.span_start;

  if (
    declaration.declKind !== "function" ||
    !declaration.signature?.endsWith("=>") ||
    start == null
  )
    return undefined;

  const sameScope = factsByName(
    graph,
    declaration.name,
    file,
  ).filter(
    ({ fact }) =>
      fact.line === declaration.line &&
      fact.inClass === declaration.inClass &&
      fact.inFunction === declaration.inFunction,
  );

  const keys = sameScope.filter(
    ({ fact }) =>
      fact.referenceKind === "property-key" &&
      fact.name_start != null &&
      fact.name_end != null &&
      fact.name_end <= start,
  );

  const key = keys[0]?.fact;

  if (keys.length !== 1 || !key?.origin?.symbol || key.targetCandidates)
    return undefined;

  const shorthand = sameScope.some(
    ({ fact }) =>
      fact.role === "ref" &&
      fact.referenceKind == null &&
      fact.name_start === key.name_start,
  );

  return shorthand ? undefined : key;
}

export function selectUsage(
  src: QuerySource,
  graph: GraphData,
  query: FactsQuery,
  located: Point,
): Located {
  if (!query.symbol) return located;

  if (
    located.fact?.role === "decl" &&
    (query.line == null || located.fact.line === query.line)
  ) {
    const key =
      query.line != null && query.symbol === located.fact.name
        ? keyBeforeArrow(
            graph,
            located.fileId,
            located.fact,
          )
        : undefined;

    return key ? { ...located, fact: key } : located;
  }

  const candidates = factsOf(graph, located.fileId).filter(
    (fact) =>
      (fact.name === query.symbol || fact.symbol === query.symbol) &&
      (query.line == null || fact.line === query.line),
  );

  const targets = new Map<string, Fact>();

  for (const fact of candidates) {
    const key = usageKey(graph, fact);

    if (!targets.has(key)) targets.set(key, fact);
  }

  if (targets.size > 1)
    return {
      error: factsFail(
        "Несколько целей одного имени — укажи line или точный symbol",
        {
          hits: [...targets.values()].map((fact) =>
            usageHit(
              src,
              graph,
              located,
              fact,
            ),
          ),
          why: { reason: "no-edge" },
        },
      ),
    };

  const fact = targets.values().next().value;

  if (fact) return { ...located, fact, name: fact.name };

  if (query.line != null && located.fact?.role !== "decl")
    return {
      error: factsFail(
        `Использование не найдено: ${query.symbol}:${query.line}`,
      ),
    };

  return located;
}
