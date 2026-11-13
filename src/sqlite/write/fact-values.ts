/** Именованные SQL-параметры факта и его обновляемой части. */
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
  fact: Fact,
  libId: bigint | null,
) {
  return {
    line: fact.line,
    role: fact.role,
    name: fact.name,
    symbol_id: writers.dictionary.string(fact.symbol),
    decl_kind: fact.declKind ?? null,
    in_function_id: writers.dictionary.string(fact.inFunction),
    in_class_id: writers.dictionary.string(fact.inClass),
    parent_id: writers.dictionary.string(fact.parent),
    object: fact.object ?? null,
    is_new: fact.isNew === true ? 1 : null,
    guard: fact.guard ?? null,
    access: fact.access ?? null,
    jsx_attr: fact.jsxAttr ?? null,
    args_json: fact.args ? JSON.stringify(fact.args) : null,
    name_start: fact.name_start ?? null,
    name_end: fact.name_end ?? null,
    reference_kind: fact.referenceKind ?? null,
    call_start: fact.call_start ?? null,
    call_end: fact.call_end ?? null,
    ...resolutionValues(
      writers,
      fact,
      libId,
    ),
  };
}
