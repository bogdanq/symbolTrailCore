import type { FileTag, Node } from "../../../code-index/file-graph";
import type { IndexDb } from "../../open";

export function readFileNodes(db: IndexDb, repo: string): Record<string, Node> {
  const rows = db
    .prepare("SELECT id, abs_path, tag FROM file WHERE repo = ? ORDER BY id")
    .all(repo) as { id: string; abs_path: string; tag: FileTag | null }[];

  const files: Record<string, Node> = {};

  for (const row of rows) {
    files[row.id] = {
      id: row.id,
      absPath: row.abs_path,
      out: [],
      in: [],
      exports: {},
      ...(row.tag === "test" ? { tag: "test" as const } : {}),
    };
  }

  return files;
}
