/** Позиционные параметры вставки и именованные параметры обновления факта. */
import type { Fact } from "../../code-index/fact-graph";
import type { createFactDictionary } from "./fact-dictionary";
import { validateTargetCandidates } from "./candidate-validation";

export const RESOLUTION_COLUMNS = [
  "origin_file_id",
  "origin_symbol_id",
  "origin_repo",
  "likely",
  "overrides_id",
  "lib_id",
  "origin_source",
  "origin_target",
  "binding_file_id",
  "binding_symbol_id",
  "binding_repo",
  "candidates_reason",
  "candidates_complete",
] as const;

export type ResolutionValues = ReturnType<typeof resolutionValues>;

export const RESOLUTION_ID_COLUMNS: ReadonlySet<string> = new Set([
  "origin_file_id",
  "origin_symbol_id",
  "overrides_id",
  "lib_id",
  "binding_file_id",
  "binding_symbol_id",
]);

type ValueWriters = { dictionary: ReturnType<typeof createFactDictionary> };

export function resolutionValues(
  writers: ValueWriters,
  fact: Fact,
  libId: bigint | null,
) {
  validateTargetCandidates(fact);

  return {
    origin_file_id: writers.dictionary.string(fact.origin?.file),
    origin_symbol_id: writers.dictionary.string(fact.origin?.symbol),
    origin_repo: fact.origin?.repo ?? null,
    likely: fact.likely ?? null,
    overrides_id: writers.dictionary.string(fact.overrides),
    lib_id: libId,
    origin_source: fact.originResolution?.source ?? null,
    origin_target: fact.originResolution?.target ?? null,
    binding_file_id: writers.dictionary.string(fact.binding?.file),
    binding_symbol_id: writers.dictionary.string(fact.binding?.symbol),
    binding_repo: fact.binding?.repo ?? null,
    candidates_reason: fact.targetCandidates?.reason ?? null,
    candidates_complete: fact.targetCandidates
      ? Number(fact.targetCandidates.complete)
      : null,
  };
}

export function factValues(
  writers: ValueWriters,
  repo: string,
  fileId: bigint,
  fact: Fact,
  libId: bigint | null,
) {
  validateTargetCandidates(fact);

  return [
    repo,
    fileId,
    fact.line,
    fact.role,
    fact.name,
    writers.dictionary.string(fact.symbol),
    fact.declKind ?? null,
    writers.dictionary.string(fact.inFunction),
    writers.dictionary.string(fact.inClass),
    writers.dictionary.string(fact.parent),
    writers.dictionary.string(fact.origin?.file),
    writers.dictionary.string(fact.origin?.symbol),
    fact.origin?.repo ?? null,
    fact.likely ?? null,
    fact.object ?? null,
    fact.isNew === true ? 1 : null,
    fact.guard ?? null,
    fact.access ?? null,
    fact.jsxAttr ?? null,
    writers.dictionary.string(fact.overrides),
    fact.args ? JSON.stringify(fact.args) : null,
    libId,
    fact.name_start ?? null,
    fact.name_end ?? null,
    fact.referenceKind ?? null,
    fact.call_start ?? null,
    fact.call_end ?? null,
    fact.originResolution?.source ?? null,
    fact.originResolution?.target ?? null,
    writers.dictionary.string(fact.binding?.file),
    writers.dictionary.string(fact.binding?.symbol),
    fact.binding?.repo ?? null,
    fact.targetCandidates?.reason ?? null,
    fact.targetCandidates ? Number(fact.targetCandidates.complete) : null,
  ];
}
