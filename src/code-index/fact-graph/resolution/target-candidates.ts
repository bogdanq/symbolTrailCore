/** Множество известных целей не подменяет точное происхождение факта. */
import type { Fact, TargetCandidate } from "../model/types.ts";

export type IndexedTarget = Extract<TargetCandidate, { kind: "indexed" }>;

export function indexedTargetKey(target: IndexedTarget): string {
  return JSON.stringify([
    target.file,
    target.symbol,
    target.repo,
    target.target,
  ]);
}

export function resetResolvedTarget(fact: Fact): void {
  delete fact.origin;
  delete fact.originResolution;
  delete fact.lib;
  delete fact.likely;
  delete fact.targetCandidates;
}

export function stampTargetCandidates(
  fact: Fact,
  candidates: NonNullable<Fact["targetCandidates"]>,
): void {
  resetResolvedTarget(fact);
  fact.targetCandidates = candidates;
}
