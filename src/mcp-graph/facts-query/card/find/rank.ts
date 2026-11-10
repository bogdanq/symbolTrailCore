/** Влияние ранжирует полный набор; размер страницы не меняет приоритет точек. */
import { graphQuery } from "../../graph/index.ts";
import type { QuerySource, SearchHit } from "../../../types.ts";
import { summarizeDeclarations } from "../../graph/declaration-summary.ts";
import { locateDeclarations } from "../../graph/locate-declarations.ts";

const IMPACT_RANK_THRESHOLD = 10;

function externalFanIn(
  src: QuerySource,
  hit: SearchHit,
  repo?: string,
): number {
  if (hit.role !== "decl" || !hit.symbol) return 0;

  const result = graphQuery(src, {
    file: hit.file,
    symbol: hit.name,
    line: hit.line,
    repo: hit.repo ?? repo,
    format: "metric",
  });

  return result.metric?.fanIn ?? 0;
}

export function rankByImpact(
  src: QuerySource,
  hits: SearchHit[],
  repo?: string,
): SearchHit[] {
  if (hits.length <= IMPACT_RANK_THRESHOLD) return hits;

  const declarations = hits.filter((hit) => hit.role === "decl" && hit.symbol);

  const rows = locateDeclarations(
    src,
    declarations,
    repo,
  );

  const summaries = summarizeDeclarations(src, [...rows.values()]);

  return hits
    .map((hit) => {
      const row = rows.get(hit);

      return {
        hit,
        fanIn: row
          ? summaries.get(row)!.fanIn
          : externalFanIn(
              src,
              hit,
              repo,
            ),
      };
    })
    .sort((left, right) => right.fanIn - left.fanIn)
    .map(({ hit }) => hit);
}
