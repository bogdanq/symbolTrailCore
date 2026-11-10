/** Объявления функций, классов и методов по точным адресам. */
import { sqlCallableDeclsBySymbols } from "../../sqlite/store";
import { graphsForRepo } from "../load";
import type { DeclRow, QuerySource } from "../types";
import { asIndex, mapFacts, publishRepo, repoHome } from "./context";

export function callableDeclsBySymbols(
  src: QuerySource,
  symbols: string[],
): DeclRow[] {
  const index = asIndex(src);

  return callableDeclsByTargets(
    src,
    index.graphs.flatMap((graph) =>
      symbols.map((symbol) => ({
        symbol,
        repo: graph.repo ?? graph.sql?.repo,
      })),
    ),
  );
}

export function callableDeclsByTargets(
  src: QuerySource,
  targets: readonly { symbol: string; repo?: string }[],
): DeclRow[] {
  const index = asIndex(src);

  if (index.db) {
    const scoped = targets.flatMap((target) =>
      graphsForRepo(index, target.repo).map((graph) => ({
        symbol: target.symbol,
        repo: repoHome(index, graph),
      })),
    );

    return publishRepo(index, sqlCallableDeclsBySymbols(index.db, scoped));
  }

  const want = new Set(
    targets.map((target) => JSON.stringify([target.repo, target.symbol])),
  );

  const out: DeclRow[] = [];

  for (const graph of index.graphs) {
    for (const row of mapFacts(graph)) {
      if (
        row.fact.role !== "decl" ||
        !row.fact.symbol ||
        !want.has(JSON.stringify([graph.repo, row.fact.symbol]))
      )
        continue;

      const k = row.fact.declKind;

      if (k !== "function" && k !== "class" && k !== "method") continue;

      out.push(row);
    }
  }

  return out;
}
