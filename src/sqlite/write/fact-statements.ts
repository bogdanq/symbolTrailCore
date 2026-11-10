/** Операции компактного хранилища фактов, объявлений и карточек библиотек. */
import type { Fact } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import { createFactDictionary } from "./fact-dictionary";
import type { FactReferences } from "./fact-references";
import { createCandidateTargets } from "./candidate-targets";

export function prepareFactWriters(db: IndexDb, references?: FactReferences) {
  return {
    references,
    dictionary: createFactDictionary(db, references?.record),
    candidateTargets: createCandidateTargets(db),
    deleteFacts: db.prepare(
      `DELETE FROM fact_data WHERE (repo, file_id) IN (
         SELECT repo, id FROM fact_file WHERE repo = ? AND file = ?
       )`,
    ),
    insertLib: db
      .prepare(
        `INSERT INTO lib (repo, pkg, name, signature, version, symbol)
       VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .safeIntegers(),
    insertFact: db.prepare(
      `INSERT INTO fact_data (
        repo, file_id, line, role, name, symbol_id, decl_kind, in_function_id, in_class_id, parent_id,
        origin_file_id, origin_symbol_id, origin_repo, likely, object, is_new, guard, access,
        jsx_attr, overrides_id, args_json, lib_id, name_start, name_end, reference_kind, call_start, call_end,
        origin_source, origin_target, binding_file_id, binding_symbol_id, binding_repo,
        candidates_reason, candidates_complete
      ) VALUES (
        @repo, @file_id, @line, @role, @name, @symbol_id, @decl_kind, @in_function_id, @in_class_id, @parent_id,
        @origin_file_id, @origin_symbol_id, @origin_repo, @likely, @object, @is_new, @guard, @access,
        @jsx_attr, @overrides_id, @args_json, @lib_id, @name_start, @name_end, @reference_kind, @call_start, @call_end,
        @origin_source, @origin_target, @binding_file_id, @binding_symbol_id, @binding_repo,
        @candidates_reason, @candidates_complete
      )`,
    ),
    factIdentities: db.prepare<
      [repo: string, file: string],
      {
        id: number;
        line: number;
        role: Fact["role"];
        name: string;
        symbol: string;
        name_start: number | null;
        name_end: number | null;
        reference_kind: Fact["referenceKind"] | null;
      }
    >(
      `SELECT id, line, role, name, symbol, name_start, name_end, reference_kind
       FROM fact WHERE repo = ? AND file = ? ORDER BY id`,
    ),
    updateResolution: db.prepare(
      `UPDATE fact_data SET origin_file_id = @origin_file_id, origin_symbol_id = @origin_symbol_id,
       origin_repo = @origin_repo, likely = @likely, overrides_id = @overrides_id, lib_id = @lib_id,
       origin_source = @origin_source, origin_target = @origin_target,
       binding_file_id = @binding_file_id, binding_symbol_id = @binding_symbol_id,
       binding_repo = @binding_repo,
       candidates_reason = @candidates_reason, candidates_complete = @candidates_complete
       WHERE id = @id`,
    ),
    insertDecl: db.prepare(
      `INSERT INTO decl (
        fact_id, signature, span_start, span_end, import_source, import_name, import_type_only
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertCandidate: db.prepare(
      `INSERT INTO fact_target_candidates (fact_id, ord, target_id)
       VALUES (?, ?, ?)`,
    ),
    deleteCandidates: db.prepare(
      "DELETE FROM fact_target_candidates WHERE fact_id = ?",
    ),
    gcLibs: db.prepare(
      `DELETE FROM lib WHERE repo = ? AND id NOT IN (
         SELECT DISTINCT lib_id FROM fact_data WHERE repo = ? AND lib_id IS NOT NULL
         UNION
         SELECT t.lib_id FROM fact_target_candidates c
         JOIN candidate_target t ON t.id = c.target_id
         JOIN fact_data f ON f.id = c.fact_id
         WHERE f.repo = lib.repo AND t.lib_id IS NOT NULL
       )`,
    ),
  };
}
