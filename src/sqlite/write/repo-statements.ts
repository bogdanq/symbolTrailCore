import type { IndexDb } from "../open";

export function prepareRepoWriters(db: IndexDb) {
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
  };
}
