import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { DirectoryTarget } from "../src/pages/repo/types/directory.ts";
import {
  firstFolder,
  neighborDirectory,
  parentDirectory,
} from "../src/pages/repo/utils/prefix.ts";

type DirectoryEdge = {
  from_file: string;
  to_file: string;
  to_repo: string | null;
};

export function readDirectoryTarget(
  db: IndexDb,
  repo: string,
  path: string,
  prefix: string,
): DirectoryTarget {
  const edges = db
    .prepare<{ repo: string; prefix: string }, DirectoryEdge>(
      `
    SELECT e.from_file, e.to_file, e.to_repo FROM file_edge e
    JOIN file source ON source.repo = e.repo AND source.id = e.from_file
    WHERE e.repo = :repo AND e.kind IN ('import', 'reexport')
      AND (:prefix = '' OR e.from_file = :prefix
        OR substr(e.from_file, 1, length(:prefix) + 1) = :prefix || '/')
      AND (COALESCE(e.to_repo, e.repo) <> :repo OR NOT (
        :prefix = '' OR e.to_file = :prefix
        OR substr(e.to_file, 1, length(:prefix) + 1) = :prefix || '/'
      ))
    ORDER BY e.from_file DESC, e.id DESC
  `,
    )
    .iterate({ repo, prefix });

  const doors = new Map<string, boolean>();

  // Последняя запись в карте определяет адрес при совпадении локального и внешнего каталога.
  for (const edge of edges) {
    const targetRepo = edge.to_repo ?? repo;

    if (parentDirectory(edge.from_file) === path) {
      let hasDoor = doors.get(edge.from_file);

      if (hasDoor === undefined) {
        hasDoor = hasExportDoor(
          db,
          repo,
          prefix,
          edge.from_file,
        );

        doors.set(edge.from_file, hasDoor);
      }

      if (!hasDoor) return { repo, path };
    }

    const targetPath =
      targetRepo === repo
        ? neighborDirectory(prefix, edge.to_file)
        : firstFolder(edge.to_file);

    const key =
      targetRepo === repo ? targetPath : `${targetRepo}/${targetPath}`;

    if (key === path) return { repo: targetRepo, path: targetPath };
  }

  return { repo, path };
}

function hasExportDoor(
  db: IndexDb,
  repo: string,
  prefix: string,
  file: string,
): boolean {
  if (prefix === "") return false;

  return (
    db
      .prepare<
        { repo: string; prefix: string; file: string },
        { found: number }
      >(
        `
    SELECT 1 AS found FROM export x
    CROSS JOIN fact_string origin CROSS JOIN fact_data c
    JOIN fact_file source ON source.repo = c.repo AND source.id = c.file_id
    WHERE x.repo = :repo AND x.file = :file
      AND (x.decl_file = :prefix
        OR substr(x.decl_file, 1, length(:prefix) + 1) = :prefix || '/')
      AND origin.value = x.decl_file AND c.origin_file_id = origin.id
      AND c.repo = :repo AND c.role = 'call' AND c.origin_home = :repo
      AND source.file <> :prefix
      AND substr(source.file, 1, length(:prefix) + 1) <> :prefix || '/'
    LIMIT 1
  `,
      )
      .get({ repo, prefix, file }) !== undefined
  );
}
