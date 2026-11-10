/** Адресный поиск импортирующих файлов по имени спецификатора. */
import type { IndexDb } from "../open";

export type SpecifierEdge = {
  fromFile: string;
  toFile: string;
  line?: number;
  nameLine?: number;
  importerRepo: string;
  toRepo: string | null;
};

/** edge_specifier_name → импортёры имени. */
export function sqlEdgesBySpecifierName(
  db: IndexDb,
  name: string,
): SpecifierEdge[] {
  const rows = db
    .prepare(
      `SELECT e.from_file, e.to_file, e.line, e.repo, e.to_repo,
              s.line AS spec_line
       FROM edge_specifier s
       JOIN file_edge e ON e.id = s.edge_id
       WHERE s.name = ? AND e.kind = 'import' AND e.side_effect IS NULL
       ORDER BY e.id`,
    )
    .all(name) as {
    from_file: string;
    to_file: string;
    line: number | null;
    repo: string;
    to_repo: string | null;
    spec_line: number | null;
  }[];

  return rows.map((row) => {
    const edge: SpecifierEdge = {
      fromFile: row.from_file,
      toFile: row.to_file,
      importerRepo: row.repo,
      toRepo: row.to_repo,
    };

    if (row.line != null) edge.line = row.line;

    if (row.spec_line != null) edge.nameLine = row.spec_line;

    return edge;
  });
}
