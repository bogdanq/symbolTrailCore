/** Единая проекция экспортных адресов для полного снимка и лёгкого file-map. */
import type { Node } from "../../code-index/file-graph/types";
import type { IndexDb } from "../open";

type ExportRow = {
  file: string;
  name: string;
  decl_file: string;
  line: number;
  decl_offset: number | null;
};

export function attachExports(
  db: IndexDb,
  repo: string,
  fileMap: Record<string, Node>,
): void {
  const rows = db
    .prepare(
      "SELECT file, name, decl_file, line, decl_offset FROM export WHERE repo = ? ORDER BY file, name",
    )
    .all(repo) as ExportRow[];

  for (const row of rows) {
    const node = fileMap[row.file];

    if (!node) continue;

    node.exports[row.name] = {
      file: row.decl_file,
      line: row.line,
      ...(row.decl_offset == null ? {} : { offset: row.decl_offset }),
    };
  }
}
