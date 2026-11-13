/** Подготовленные операции репозитория, файлов и их связей. */
import type { IndexDb } from "../open";

export function prepareFileWriters(db: IndexDb) {
  return {
    deleteRepo: db.prepare("DELETE FROM repo WHERE name = ?"),
    insertRepo: db.prepare(
      `INSERT INTO repo (name, root, pkg, at, head_sha) VALUES (?, ?, ?, ?, ?)`,
    ),
    upsertRepo: db.prepare(
      `INSERT INTO repo (name, root, pkg, at, head_sha) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         root = excluded.root,
         pkg = excluded.pkg,
         at = excluded.at,
         head_sha = excluded.head_sha`,
    ),
    insertFile: db.prepare(
      `INSERT INTO file (repo, id, abs_path, tag, content_hash, size, mtime_ns) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    upsertFile: db.prepare(
      `INSERT INTO file (repo, id, abs_path, tag, content_hash, size, mtime_ns) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(repo, id) DO UPDATE SET
         abs_path = excluded.abs_path,
         tag = excluded.tag,
         content_hash = excluded.content_hash,
         size = excluded.size,
         mtime_ns = excluded.mtime_ns`,
    ),
    updateStamp: db.prepare(
      `UPDATE file SET size = ?, mtime_ns = ? WHERE repo = ? AND id = ?`,
    ),
    deleteFile: db.prepare("DELETE FROM file WHERE repo = ? AND id = ?"),
    deleteEdgesFrom: db.prepare(
      "DELETE FROM file_edge WHERE repo = ? AND from_file = ?",
    ),
    deleteEdgesTo: db.prepare(
      "DELETE FROM file_edge WHERE repo = ? AND to_file = ? AND to_repo IS NULL",
    ),
    deleteExports: db.prepare("DELETE FROM export WHERE repo = ? AND file = ?"),
    storedEdges: db.prepare<
      [repo: string, file: string],
      {
        edge_id: string;
        to_file: string;
        kind: string;
        line: number | null;
        to_repo: string | null;
        side_effect: number | null;
        import_range: string | null;
        spec_name: string | null;
        spec_line: number | null;
      }
    >(
      `SELECT CAST(e.id AS TEXT) AS edge_id, e.to_file, e.kind, e.line,
              e.to_repo, e.side_effect, e.import_range,
              s.name AS spec_name, s.line AS spec_line
       FROM file_edge e
       LEFT JOIN edge_specifier s ON s.edge_id = e.id
       WHERE e.repo = ? AND e.from_file = ?
       ORDER BY e.id, s.ord`,
    ),
    storedExports: db.prepare<
      [repo: string, file: string],
      {
        name: string;
        decl_file: string;
        line: number;
        decl_offset: number | null;
      }
    >(
      `SELECT name, decl_file, line, decl_offset FROM export
       WHERE repo = ? AND file = ?`,
    ),
    deleteChunks: db.prepare("DELETE FROM chunk WHERE repo = ? AND file = ?"),
    deleteBlame: db.prepare("DELETE FROM blame WHERE repo = ? AND file = ?"),
    deleteDeclLinesFile: db.prepare(
      "DELETE FROM decl_line WHERE repo = ? AND file = ?",
    ),
    deleteShaPointsFile: db.prepare(
      "DELETE FROM sha_point WHERE repo = ? AND file = ?",
    ),
    insertEdge: db
      .prepare(
        `INSERT INTO file_edge (repo, from_file, to_file, kind, line, to_repo, side_effect, import_range) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .safeIntegers(true),
    insertSpec: db.prepare(
      `INSERT INTO edge_specifier (edge_id, ord, name, line) VALUES (?, ?, ?, ?)`,
    ),
    insertExport: db.prepare(
      `INSERT INTO export (repo, file, name, decl_file, line, decl_offset) VALUES (?, ?, ?, ?, ?, ?)`,
    ),
  };
}
