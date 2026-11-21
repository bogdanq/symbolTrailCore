import type { EdgeKind } from "../../../code-index/file-graph";
import type { IndexDb } from "../../open";

export type EdgeRow = {
  id: string;
  repo: string;
  from_file: string;
  to_file: string;
  kind: EdgeKind;
  line: number | null;
  to_repo: string | null;
  side_effect: 1 | null;
  import_range: string | null;
  spec_name: string | null;
  spec_line: number | null;
};

export type SpecifierRow = { name: string; line: number | null };
type EdgeGroup = { row: EdgeRow; specs: SpecifierRow[] };

export function readEdgeGroups(
  db: IndexDb,
  repo: string,
  includeIncoming: boolean,
): Iterable<EdgeGroup> {
  const condition = includeIncoming
    ? "e.repo = ? OR e.to_repo = ?"
    : "e.repo = ?";

  const rows = db
    .prepare(
      `SELECT CAST(e.id AS TEXT) AS id, e.repo, e.from_file, e.to_file,
            e.kind, e.line, e.to_repo, e.side_effect, e.import_range,
            s.name AS spec_name, s.line AS spec_line
     FROM file_edge e
     LEFT JOIN edge_specifier s ON s.edge_id = e.id
     WHERE ${condition}
     ORDER BY e.id, s.ord`,
    )
    .all(...(includeIncoming ? [repo, repo] : [repo])) as EdgeRow[];

  const groups = new Map<string, EdgeGroup>();

  for (const row of rows) {
    const group = groups.get(row.id) ?? { row, specs: [] };

    if (row.spec_name != null) {
      group.specs.push({ name: row.spec_name, line: row.spec_line });
    }

    groups.set(row.id, group);
  }

  return groups.values();
}
