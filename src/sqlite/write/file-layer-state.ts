/** Сравнение сохраняемых полей без потери порядка и позиций спецификаторов. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";

type Node = RepoMaps["fileMap"][string];
type Edge = Node["out"][number];
type EdgeRow = ReturnType<Writers["storedEdges"]["all"]>[number];
type ExportRow = ReturnType<Writers["storedExports"]["all"]>[number];

export function specifierLine(edge: Edge, name: string): number | null {
  return edge.nameLine &&
    Object.prototype.hasOwnProperty.call(edge.nameLine, name)
    ? (edge.nameLine[name] ?? null)
    : null;
}

function sameEdge(row: EdgeRow, edge: Edge): boolean {
  return (
    row.to_file === edge.to &&
    row.kind === edge.kind &&
    row.line === (edge.line ?? null) &&
    row.to_repo === (edge.repo ?? null) &&
    row.side_effect === (edge.sideEffect ? 1 : null) &&
    row.import_range ===
      (edge.importRange ? JSON.stringify(edge.importRange) : null)
  );
}

export function sameOutEdges(rows: EdgeRow[], edges: Edge[]): boolean {
  let cursor = 0;

  for (const edge of edges) {
    const first = rows[cursor];

    if (!first || !sameEdge(first, edge)) return false;

    const names = edge.specifiers.length ? edge.specifiers : [null];

    for (const name of names) {
      const row = rows[cursor];

      if (
        !row ||
        row.edge_id !== first.edge_id ||
        row.spec_name !== name ||
        row.spec_line !== (name === null ? null : specifierLine(edge, name))
      )
        return false;

      cursor += 1;
    }

    if (rows[cursor]?.edge_id === first.edge_id) return false;
  }

  return cursor === rows.length;
}

export function sameExports(
  rows: ExportRow[],
  exports: Node["exports"],
): boolean {
  const entries = Object.entries(exports);

  if (entries.length !== rows.length) return false;

  const stored = new Map(rows.map((row) => [row.name, row]));

  return entries.every(([name, site]) => {
    const row = stored.get(name);

    return (
      row?.decl_file === site.file &&
      row.line === site.line &&
      row.decl_offset === (site.offset ?? null)
    );
  });
}
