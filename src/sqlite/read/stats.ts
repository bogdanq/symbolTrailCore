/** Small inventory queries shared by readers and the indexing pipeline. */
import type { IndexDb } from "../open";

export function readFactFiles(db: IndexDb, repo: string): string[] {
  const rows = db
    .prepare(
      `
      SELECT ff.file FROM fact_file ff
      WHERE ff.repo = ? AND EXISTS (
        SELECT 1 FROM fact_data f
        WHERE f.repo = ff.repo AND f.file_id = ff.id
      )
      ORDER BY ff.file
    `,
    )
    .all(repo) as { file: string }[];

  return rows.map((row) => row.file);
}

export function countStoredFiles(db: IndexDb): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM file").get() as
    { n: number } | undefined;

  return row?.n ?? 0;
}
