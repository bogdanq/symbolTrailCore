import type { IndexDb } from "../../open.ts";

export function prepareCandidateTargetWriters(db: IndexDb) {
  const insert = db
    .prepare(
      `
    INSERT INTO candidate_target (
      kind, target_repo, target_file, target_symbol, target_category, lib_id
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING RETURNING id
  `,
    )
    .safeIntegers();

  const selectIndexed = db
    .prepare(
      `
    SELECT id FROM candidate_target WHERE kind = 'indexed'
      AND target_repo = ? AND target_file = ?
      AND target_symbol = ? AND target_category = ?
  `,
    )
    .safeIntegers();

  const selectLibrary = db
    .prepare(
      "SELECT id FROM candidate_target WHERE kind = 'library' AND lib_id = ?",
    )
    .safeIntegers();

  return { insert, selectIndexed, selectLibrary };
}
