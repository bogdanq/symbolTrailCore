import { buildFactsMap } from "../../../fact-graph/builder/build.ts";
import type { FactsMap } from "../../../fact-graph/model/types.ts";
import type { ParsedFile } from "../../parse/parse-pool.ts";
import type { RepoWritePlan } from "../../../../sqlite/store.ts";
import { readSeedFacts } from "../stored.ts";
import { preparsedOf, type SnapshotInput } from "../work.ts";
import type { WalkGraph } from "./graph.ts";

/** Git читает объявления, не изменяя сырой кэш для прохода родителя. */
function declarationsOf(parsed: ReadonlyMap<string, ParsedFile>): FactsMap {
  const facts: FactsMap = {};

  for (const [id, row] of parsed) {
    const declarations = row.facts.filter((fact) => fact.role === "decl");

    if (declarations.length > 0) facts[id] = { facts: declarations };
  }

  return facts;
}

export function buildWalkFacts(
  input: SnapshotInput,
  graph: Pick<WalkGraph, "fileMap" | "parsed" | "context">,
  selection: { full: boolean; plan: RepoWritePlan | null },
) {
  const { full, plan } = selection;

  const extractIds =
    !full && plan ? [...plan.files, ...(plan.resolve ?? [])] : undefined;

  const seed =
    extractIds && input.dbPath
      ? readSeedFacts(
          input.dbPath,
          input.name,
          extractIds,
        )
      : undefined;

  let tscMs = 0;
  let tscStart = 0;
  const deferredFacts = input.deferFacts && input.deferTypes && plan === null;

  const factsMap = deferredFacts
    ? declarationsOf(graph.parsed)
    : buildFactsMap(graph.fileMap, {
        context: graph.context,
        preparsed: preparsedOf(graph.parsed),
        deferTypes: input.deferTypes,
        onTypes: (phase) => {
          if (phase === "start") tscStart = performance.now();

          else tscMs = performance.now() - tscStart;

          input.onTypes?.(phase);
        },
        ...(extractIds && seed
          ? { extractOnly: new Set(extractIds), seedFacts: seed }
          : {}),
      });

  return { factsMap, deferredFacts, tscMs };
}

export type WalkFacts = ReturnType<typeof buildWalkFacts>;
