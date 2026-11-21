/** Пакетная гидратация связей типов и использующих тип объявлений. */
import {
  sqlTypeRelations,
  type FactTarget,
  type TypeTarget,
} from "../../sqlite/store";
import { graphsForRepo } from "../load";
import type { DeclRow, LoadedIndex, QuerySource } from "../types";
import { callableDeclsByTargets } from "./callable-declarations";
import { asIndex, publishRepo, repoHome } from "./context";
import { typeRelationReads, type TypeReads } from "./read-context";
import { prefetchRelations } from "./relation-cache";
import { prefetchExportDeclarations } from "./export-prefetch";

function missingTypeTargets(
  index: LoadedIndex,
  declarations: readonly DeclRow[],
  cache: ReadonlyMap<string, TypeReads>,
): TypeTarget[] {
  const targets = new Map<string, TypeTarget>();

  for (const row of declarations) {
    if (row.fact.declKind !== "type") continue;

    const graph = graphsForRepo(index, row.repo)[0];

    if (!graph) continue;

    const target = {
      repo: repoHome(index, graph),
      symbol: row.fact.symbol,
      name: row.fact.name,
    };

    const key = JSON.stringify([target.repo, target.symbol]);

    if (!cache.has(key)) targets.set(key, target);
  }

  return [...targets.values()];
}

function indexCallables(
  index: LoadedIndex,
  callables: readonly DeclRow[],
): Map<string, number[]> {
  const byTarget = new Map<string, number[]>();

  for (const [position, row] of callables.entries()) {
    const graph = graphsForRepo(index, row.repo)[0]!;
    const key = JSON.stringify([repoHome(index, graph), row.fact.symbol]);
    const group = byTarget.get(key) ?? [];
    group.push(position);
    byTarget.set(key, group);
  }

  return byTarget;
}

function callablesForParents(
  parents: readonly FactTarget[],
  byTarget: ReadonlyMap<string, readonly number[]>,
  callables: readonly DeclRow[],
): DeclRow[] {
  const positions = new Set<number>();

  for (const parent of parents) {
    const key = JSON.stringify([parent.repo, parent.symbol]);

    for (const position of byTarget.get(key) ?? []) positions.add(position);
  }

  // Порядок фактов сохраняется независимо от порядка родителей типа.
  return [...positions]
    .sort((left, right) => left - right)
    .map((position) => callables[position]!);
}

export function prefetchTypeRelations(
  src: QuerySource,
  declarations: readonly DeclRow[],
): void {
  const index = asIndex(src);
  const cache = typeRelationReads(src);

  if (!index.db || !cache) return;

  const targets = missingTypeTargets(
    index,
    declarations,
    cache,
  );

  if (targets.length === 0) return;

  const relations = sqlTypeRelations(index.db, targets);

  const callables = callableDeclsByTargets(
    src,
    relations.flatMap((row) => row.parents),
  );

  const byTarget = indexCallables(index, callables);
  const related: DeclRow[] = [];

  for (const row of relations) {
    const members = publishRepo(index, row.members);

    const ordered = callablesForParents(
      row.parents,
      byTarget,
      callables,
    );

    cache.set(JSON.stringify([row.target.repo, row.target.symbol]), {
      members,
      parents: row.parents,
      callables: ordered,
    });

    related.push(...members, ...ordered);
  }

  prefetchRelations(
    src,
    related.map((row) => ({ symbol: row.fact.symbol, repo: row.repo })),
  );

  prefetchExportDeclarations(src, related);
}
