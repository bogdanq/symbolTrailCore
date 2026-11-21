/** Только записи в binding: контекст TS не требует остальных фактов использования. */
import type { IndexDb } from "../open.ts";

type StoredWriteSite = {
  file: string;
  name: string;
  position: number | null;
};

export function readWriteSites(
  db: IndexDb,
  repo: string,
  files: readonly string[],
): Iterable<StoredWriteSite> {
  if (files.length === 0) return [];

  return db
    .prepare<[string, string, string], StoredWriteSite>(
      `
    SELECT ff.file, f.name, f.name_start AS position
    FROM fact_data f
    JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
    WHERE f.repo = ? AND f.role = 'ref' AND f.access = 'write'
      AND f.file_id IN (
        SELECT id FROM fact_file
        WHERE repo = ? AND file IN (SELECT value FROM json_each(?))
      )
    ORDER BY f.id
  `,
    )
    .iterate(
      repo,
      repo,
      JSON.stringify(files),
    );
}
