/** Small inventory queries shared by readers and the indexing pipeline. */
import type { IndexDb } from "../open";

export function readFactFiles(db: IndexDb, repo: string): string[] {
  const rows = db
    .prepare("SELECT file FROM fact WHERE repo = ? GROUP BY file ORDER BY file")
    .all(repo) as { file: string }[];

  return rows.map((row) => row.file);
}

export function countStoredFiles(db: IndexDb): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM file").get() as
    { n: number } | undefined;

  return row?.n ?? 0;
}
