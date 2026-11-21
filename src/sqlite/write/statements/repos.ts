import type { IndexDb } from "../../open.ts";

export function prepareRepoWriters(db: IndexDb) {
  return {
    saveConfiguration: db.prepare(
      "INSERT INTO repo_watch(repo, configuration) VALUES (?, ?) ON CONFLICT(repo) DO UPDATE SET configuration = excluded.configuration",
    ),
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

export const UPDATE_HEAD_SQL =
  "UPDATE repo SET head_sha = ? WHERE name = ? AND head_sha IS NOT ?";
