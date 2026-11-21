/** Операции компактного хранилища фактов, объявлений и карточек библиотек. */
import type { Fact } from "../../../code-index/fact-graph";
import type { IndexDb } from "../../open.ts";
import { createFactDictionary } from "../fact-dictionary.ts";
import type { FactReferences } from "../fact-references.ts";
import { createCandidateTargets } from "../candidate-targets.ts";
import { prepareLibraryWriters } from "./libraries.ts";
import { RESOLUTION_COLUMNS, RESOLUTION_ID_COLUMNS } from "../fact-values.ts";

export const FACT_INSERT_COLUMNS = [
  "repo",
  "file_id",
  "line",
  "role",
  "name",
  "symbol_id",
  "decl_kind",
  "in_function_id",
  "in_class_id",
  "parent_id",
  "origin_file_id",
  "origin_symbol_id",
  "origin_repo",
  "likely",
  "object",
  "is_new",
  "guard",
  "access",
  "jsx_attr",
  "overrides_id",
  "args_json",
  "lib_id",
  "name_start",
  "name_end",
  "reference_kind",
  "call_start",
  "call_end",
  "origin_source",
  "origin_target",
  "binding_file_id",
  "binding_symbol_id",
  "binding_repo",
  "candidates_reason",
  "candidates_complete",
] as const;

export const DECL_INSERT_COLUMNS = [
  "fact_id",
  "signature",
  "span_start",
  "span_end",
  "import_source",
  "import_name",
  "import_type_only",
] as const;

export const CANDIDATE_INSERT_COLUMNS = [
  "fact_id",
  "ord",
  "target_id",
] as const;

export function prepareFactWriters(db: IndexDb, references?: FactReferences) {
  return {
    ...prepareLibraryWriters(db),
    references,
    dictionary: createFactDictionary(db, references?.record),
    candidateTargets: createCandidateTargets(db),
    deleteFacts: db.prepare(
      `DELETE FROM fact_data WHERE (repo, file_id) IN (
         SELECT repo, id FROM fact_file WHERE repo = ? AND file = ?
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
        resolution: string;
      }
    >(
      `SELECT f.id, f.line, f.role, f.name, s.value AS symbol,
              f.name_start, f.name_end, f.reference_kind,
              json_array(${RESOLUTION_COLUMNS.map((column) =>
                RESOLUTION_ID_COLUMNS.has(column)
                  ? `CAST(f.${column} AS TEXT)`
                  : `f.${column}`,
              ).join(", ")}) AS resolution
       FROM fact_data f
       JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
       JOIN fact_string s ON s.id = f.symbol_id
       WHERE f.repo = ? AND ff.file = ? ORDER BY f.id`,
    ),
    updateResolution: db.prepare(
      `UPDATE fact_data SET ${RESOLUTION_COLUMNS.map(
        (column) => `${column} = @${column}`,
      ).join(", ")}
       WHERE id = @id`,
    ),
    factCandidates: db.prepare<
      [repo: string, file: string],
      { fact_id: number; target_id: string }
    >(
      `SELECT c.fact_id, CAST(c.target_id AS TEXT) AS target_id
       FROM fact_data f
       JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
       JOIN fact_target_candidates c ON c.fact_id = f.id
       WHERE f.repo = ? AND ff.file = ?
       ORDER BY c.fact_id, c.ord`,
    ),
    insertCandidate: db.prepare(
      `INSERT INTO fact_target_candidates (fact_id, ord, target_id)
       VALUES (?, ?, ?)`,
    ),
    deleteCandidates: db.prepare(
      "DELETE FROM fact_target_candidates WHERE fact_id = ?",
    ),
  };
}
