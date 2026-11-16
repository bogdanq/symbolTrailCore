/** Точные и кандидатные ссылки должны сохранять карточки при очистке инкремента. */
import type { IndexDb } from "../../open.ts";

export function prepareLibraryWriters(db: IndexDb) {
  return {
    insertLib: db
      .prepare(
        `INSERT INTO lib (repo, pkg, name, signature, version, symbol)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .safeIntegers(),
    gcLibs: db.prepare<{ repo: string }>(
      `DELETE FROM lib WHERE repo = @repo AND id NOT IN (
         SELECT DISTINCT lib_id FROM fact_data WHERE repo = @repo AND lib_id IS NOT NULL
         UNION
         SELECT t.lib_id FROM fact_target_candidates c
         JOIN candidate_target t ON t.id = c.target_id
         JOIN fact_data f ON f.id = c.fact_id
         WHERE f.repo = @repo AND t.lib_id IS NOT NULL
       )`,
    ),
  };
}
