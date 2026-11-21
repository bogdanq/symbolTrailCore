/** Лёгкое чтение файлового графа и метаданных репозитория. */
import type { IndexDb } from "../open";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { LibCard } from "../../code-index/fact-graph";

export { readFileSkeleton } from "./file-graph";
export { sqlEdgesBySpecifierName, type SpecifierEdge } from "./specifier-edges";

export function readLibs(db: IndexDb, repoName: string): LibCard[] {
  return (
    db
      .prepare(
        "SELECT pkg, name, signature, version, symbol FROM lib WHERE repo = ? ORDER BY id",
      )
      .all(repoName) as LibraryCardSqlRow[]
  ).map(libraryCardFromRow);
}

export function readRepoMeta(
  db: IndexDb,
  repoName: string,
): { root: string; at: string } | undefined {
  const row = db
    .prepare("SELECT root, at FROM repo WHERE name = ?")
    .get(repoName) as { root: string; at: string } | undefined;

  return row;
}

/** Отсутствующий файл и NULL отпечатка остаются различимыми. */
export function readFileContentHash(
  db: IndexDb,
  repo: string,
  file: string,
): string | null | undefined {
  const row = db
    .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
    .get(repo, file) as { content_hash: string | null } | undefined;

  return row?.content_hash;
}
