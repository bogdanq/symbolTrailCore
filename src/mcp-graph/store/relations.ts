/** Обратные связи фактов по родителю, цели, привязке и переопределению. */
import {
  sqlFactsByBinding,
  sqlFactsByOrigin,
  sqlFactsByOverrides,
  sqlFactsByParent,
} from "../../sqlite/store";
import { originRepoJoin, type DeclRow, type QuerySource } from "../types";
import { asIndex, mapFacts, multiRepo, repoHome } from "./context";
import { cachedRelations, type RelationTarget } from "./relation-cache";

export { prefetchRelations } from "./relation-cache";

export function factsByParent(
  src: QuerySource,
  parent: string,
  ofRepo?: string,
): DeclRow[] {
  const index = asIndex(src);

  if (index.db) {
    const out: DeclRow[] = [];

    for (const graph of index.graphs) {
      if (ofRepo && graph.repo && graph.repo !== ofRepo) continue;

      if (!graph.sql) continue;

      if (ofRepo && graph.sql.repo !== ofRepo && graph.repo !== ofRepo)
        continue;

      const rows = sqlFactsByParent(graph.sql, parent);

      for (const row of rows) {
        if (graph.repo) row.repo = graph.repo;

        else delete row.repo;

        out.push(row);
      }
    }

    if (out.length || index.graphs.some((g) => g.sql)) return out;
  }

  const out: DeclRow[] = [];

  for (const graph of index.graphs) {
    if (ofRepo && graph.repo && graph.repo !== ofRepo) continue;

    for (const row of mapFacts(graph)) {
      if (
        row.fact.role !== "call" &&
        row.fact.role !== "ref" &&
        row.fact.role !== "type"
      ) {
        continue;
      }

      if (row.fact.parent !== parent) continue;

      out.push(row);
    }
  }

  return out;
}

function factsByTarget(
  src: QuerySource,
  of: RelationTarget,
  target: "origin" | "binding",
): DeclRow[] {
  if (!of.symbol) return [];

  const cached = cachedRelations(src, of);

  if (cached) return cached[target];

  const index = asIndex(src);

  const homeGraph =
    (of.repo
      ? index.graphs.find((g) => g.repo === of.repo || g.sql?.repo === of.repo)
      : undefined) ?? index.graphs[0];

  if (!homeGraph) return [];

  if (index.db) {
    const home = of.repo ?? repoHome(index, homeGraph);
    const multi = multiRepo(index);
    const read = target === "binding" ? sqlFactsByBinding : sqlFactsByOrigin;

    return read(
      index.db,
      home,
      of.symbol,
      (repo) => (multi ? repo : undefined),
    );
  }

  const out: DeclRow[] = [];

  for (const graph of index.graphs) {
    for (const row of mapFacts(graph)) {
      if (
        row.fact.role === "decl" &&
        (target !== "origin" || !row.fact.importBinding)
      )
        continue;

      if (row.fact[target]?.symbol !== of.symbol) continue;

      if (
        !originRepoJoin(
          row.fact[target]?.repo,
          graph.repo,
          of.repo,
        )
      )
        continue;

      out.push(row);
    }
  }

  return out;
}

export function factsByOrigin(src: QuerySource, of: RelationTarget): DeclRow[] {
  return factsByTarget(
    src,
    of,
    "origin",
  );
}

export function factsByBinding(
  src: QuerySource,
  of: RelationTarget,
): DeclRow[] {
  return factsByTarget(
    src,
    of,
    "binding",
  );
}

export function factsByOverrides(
  src: QuerySource,
  symbol: string,
  ofRepo?: string,
): DeclRow[] {
  const index = asIndex(src);

  const cached =
    ofRepo || index.graphs.length === 1
      ? cachedRelations(src, { symbol, repo: ofRepo })
      : undefined;

  if (cached) return cached.overrides;

  if (index.db) {
    return sqlFactsByOverrides(
      index.db,
      symbol,
      ofRepo ??
        (index.graphs.length === 1
          ? repoHome(index, index.graphs[0]!)
          : undefined),
      multiRepo(index),
    );
  }

  const out: DeclRow[] = [];

  for (const graph of index.graphs) {
    for (const row of mapFacts(graph)) {
      if (row.fact.role !== "decl") continue;

      if (row.fact.overrides !== symbol) continue;

      if (
        !originRepoJoin(
          undefined,
          graph.repo,
          ofRepo,
        )
      )
        continue;

      out.push(row);
    }
  }

  return out;
}
