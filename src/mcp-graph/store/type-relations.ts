/** Связи типов с полями и использующими тип объявлениями. */
import {
  sqlTypeMemberDecls,
  sqlTypePassThroughParents,
} from "../../sqlite/store";
import { originRepoJoin, type DeclRow, type QuerySource } from "../types";
import { asIndex, mapFacts, publishRepo, repoHome } from "./context";
import { graphsForRepo } from "../load";
import { typeRelationReads, type TypeReads } from "./read-context";
import { callableDeclsByTargets } from "./callable-declarations";

export {
  callableDeclsBySymbols,
  callableDeclsByTargets,
} from "./callable-declarations";

export { prefetchTypeRelations } from "./type-prefetch";

function cachedTypeRelations(
  src: QuerySource,
  symbol: string,
  repo?: string,
): TypeReads | undefined {
  const cache = typeRelationReads(src);

  if (!cache) return undefined;

  const index = asIndex(src);
  const graph = index.graphs[0];
  const home = repo ?? (graph ? repoHome(index, graph) : undefined);

  if (home == null) return undefined;

  return cache.get(JSON.stringify([home, symbol]));
}

export function typeMemberDecls(
  src: QuerySource,
  ofSymbol: string,
  ofRepo?: string,
): DeclRow[] {
  const index = asIndex(src);
  const graphs = graphsForRepo(index, ofRepo);

  const cached = graphs.map((graph) =>
    typeRelationReads(src)?.get(
      JSON.stringify([repoHome(index, graph), ofSymbol]),
    ),
  );

  if (cached.length > 0 && cached.every((row) => row !== undefined))
    return cached.flatMap((row) => row!.members);

  if (index.db)
    return publishRepo(
      index,
      graphs.flatMap((graph) =>
        sqlTypeMemberDecls(
          index.db!,
          ofSymbol,
          repoHome(index, graph),
        ),
      ),
    );

  const out: DeclRow[] = [];

  for (const graph of graphs) {
    for (const row of mapFacts(graph)) {
      if (
        row.fact.role !== "decl" ||
        row.fact.parent !== ofSymbol ||
        !row.fact.symbol
      )
        continue;

      out.push(row);
    }
  }

  return out;
}

export function typePassThroughParents(
  src: QuerySource,
  ofSymbol: string,
  ofName: string,
  ofRepo?: string,
): { symbol: string; repo?: string }[] {
  const index = asIndex(src);

  const cached = cachedTypeRelations(
    src,
    ofSymbol,
    ofRepo,
  );

  if (cached) return cached.parents;

  if (index.db)
    return sqlTypePassThroughParents(
      index.db,
      ofSymbol,
      ofName,
      ofRepo ?? repoHome(index, index.graphs[0]!),
    );

  const parents = new Map<string, { symbol: string; repo?: string }>();

  for (const graph of index.graphs) {
    for (const row of mapFacts(graph)) {
      if (row.fact.role !== "type" || !row.fact.parent) continue;

      const originHit = row.fact.origin?.symbol === ofSymbol;
      const nameHit = row.fact.name === ofName && !row.fact.origin?.symbol;

      if (!originHit && !nameHit) continue;

      if (
        !originRepoJoin(
          row.fact.origin?.repo,
          graph.repo,
          ofRepo,
        )
      )
        continue;

      const target = { symbol: row.fact.parent, repo: graph.repo };

      parents.set(JSON.stringify([target.repo, target.symbol]), target);
    }
  }

  return [...parents.values()];
}

export function typePassThroughDecls(
  src: QuerySource,
  ofSymbol: string,
  ofName: string,
  ofRepo?: string,
): DeclRow[] {
  const cached = cachedTypeRelations(
    src,
    ofSymbol,
    ofRepo,
  );

  if (cached) return cached.callables;

  return callableDeclsByTargets(
    src,
    typePassThroughParents(
      src,
      ofSymbol,
      ofName,
      ofRepo,
    ),
  );
}
