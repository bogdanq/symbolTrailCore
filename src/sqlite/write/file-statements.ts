/** Подготовленные операции файлов и удаления зависимых слоёв. */
import type { IndexDb } from "../open";
import { prepareRepoWriters } from "./repo-statements";
import { prepareFileRelationWriters } from "./file-relation-statements";

export function prepareFileWriters(db: IndexDb) {
  return {
    ...prepareRepoWriters(db),
    ...prepareFileRelationWriters(db),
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
    deleteChunks: db.prepare("DELETE FROM chunk WHERE repo = ? AND file = ?"),
    deleteBlame: db.prepare("DELETE FROM blame WHERE repo = ? AND file = ?"),
    deleteDeclLinesFile: db.prepare(
      "DELETE FROM decl_line WHERE repo = ? AND file = ?",
    ),
    deleteShaPointsFile: db.prepare(
      "DELETE FROM sha_point WHERE repo = ? AND file = ?",
    ),
  };
}
