import { forgetRepo, type IndexDb } from "../open";
import { publishIndex } from "../publication";
import { withImmediate } from "../tx";
import { flushVectorChanges } from "../vec";
import { pruneFactStrings } from "./fact-dictionary.ts";
import { pruneCandidateTargets } from "./candidate-targets";

/** Удаляет отсутствующие в выбранном наборе репозитории и ссылки на них одной транзакцией. */
export function removeUnselectedRepos(
  db: IndexDb,
  selectedNames: readonly string[],
): string[] {
  if (selectedNames.length === 0) {
    throw new Error(
      "repository reconciliation requires at least one selected root",
    );
  }

  const selected = new Set(selectedNames);

  const stored = db.prepare("SELECT name FROM repo ORDER BY name").all() as {
    name: string;
  }[];

  const removed = stored.filter((repo) => !selected.has(repo.name));

  if (removed.length === 0) return [];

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

  withImmediate(db, () => {
    for (const repo of removed) {
      deleteIncoming.run(repo.name);
      clearOrigins.run(repo.name);
      clearBindings.run(repo.name);
      markIncompleteCandidates.run(repo.name);
      deleteCandidates.run(repo.name);
      deleteRepo.run(repo.name);
    }

    flushVectorChanges(db);
    pruneCandidateTargets(db);
    pruneFactStrings(db);
    publishIndex(db);
  });

  for (const repo of stored) forgetRepo(db, repo.name);

  return removed.map((repo) => repo.name);
}
