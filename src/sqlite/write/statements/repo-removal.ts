import type { IndexDb } from "../../open.ts";

export function prepareRepoRemoval(db: IndexDb) {
  const deleteIncoming = db.prepare("DELETE FROM file_edge WHERE to_repo = ?");

  const clearOrigins = db.prepare(`
    UPDATE fact_data
    SET origin_file_id = NULL, origin_symbol_id = NULL, origin_repo = NULL,
        origin_source = NULL, origin_target = NULL,
        likely = CASE WHEN likely = 'imported' THEN NULL ELSE likely END
    WHERE origin_repo = ?
  `);

  const deleteRepo = db.prepare("DELETE FROM repo WHERE name = ?");

  const clearBindings = db.prepare(`
    UPDATE fact_data
    SET binding_file_id = NULL, binding_symbol_id = NULL, binding_repo = NULL
    WHERE binding_repo = ?
  `);

  const clearInitializers = db.prepare(`
    UPDATE fact_data
    SET initialized_by_id = NULL, initialized_by_repo = NULL
    WHERE initialized_by_repo = ?
  `);

  const markIncompleteCandidates = db.prepare(`
    UPDATE fact_data SET candidates_complete = 0
    WHERE id IN (
      SELECT c.fact_id FROM fact_target_candidates c
      JOIN candidate_target t ON t.id = c.target_id
      WHERE t.kind = 'indexed' AND t.target_repo = ?
    )
  `);

  const deleteCandidates = db.prepare(`
    DELETE FROM fact_target_candidates
    WHERE target_id IN (
      SELECT id FROM candidate_target WHERE kind = 'indexed' AND target_repo = ?
    )
  `);

  return {
    deleteIncoming,
    clearOrigins,
    clearBindings,
    clearInitializers,
    markIncompleteCandidates,
    deleteCandidates,
    deleteRepo,
  };
}
