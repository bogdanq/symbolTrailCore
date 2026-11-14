/** Подготовленные SQL-операции записи репозитория. */
import type { IndexDb } from "../open";
import { prepareFactWriters } from "./fact-statements";
import type { FactReferences } from "./fact-references";
import { prepareFileWriters } from "./file-statements.ts";

export function prepareWriters(db: IndexDb, references?: FactReferences) {
  return {
    db,
    ...prepareFactWriters(db, references),
    ...prepareFileWriters(db),
    insertCommit: db.prepare(
      `INSERT INTO "commit" (repo, sha, author, at, message) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(repo, sha) DO UPDATE SET
         author = excluded.author,
         at = excluded.at,
         message = excluded.message`,
    ),
    insertBlame: db.prepare(
      `INSERT INTO blame (repo, file, start, end, sha) VALUES (?, ?, ?, ?, ?)`,
    ),
    insertDeclLine: db.prepare(
      `INSERT INTO decl_line (repo, symbol, file, line_start, line_end) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(repo, symbol) DO UPDATE SET
         file = excluded.file,
         line_start = excluded.line_start,
         line_end = excluded.line_end`,
    ),
    insertShaPoint: db.prepare(
      `INSERT INTO sha_point (repo, sha, file, symbol) VALUES (?, ?, ?, ?)`,
    ),
    insertIssue: db.prepare(
      `INSERT INTO issue (repo, id, title, status, url) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(repo, id) DO UPDATE SET
         title = excluded.title,
         status = excluded.status,
         url = excluded.url`,
    ),
    insertCommitIssue: db.prepare(
      `INSERT INTO commit_issue (repo, sha, issue_id) VALUES (?, ?, ?)
       ON CONFLICT(repo, sha, issue_id) DO NOTHING`,
    ),
    insertChunk: db.prepare(
      `INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertChunkVec: db.prepare(
      `INSERT OR REPLACE INTO chunk_vec_pending (chunk_id, embedding, repo) VALUES (?, ?, ?)`,
    ),
    gcCommits: db.prepare(
      `DELETE FROM "commit" WHERE repo = ? AND sha NOT IN (
         SELECT DISTINCT sha FROM blame WHERE repo = ?
         UNION
         SELECT DISTINCT sha FROM sha_point WHERE repo = ?
       )`,
    ),
    gcIssues: db.prepare(
      `DELETE FROM issue WHERE repo = ? AND id NOT IN (
         SELECT DISTINCT issue_id FROM commit_issue WHERE repo = ?
       )`,
    ),
  };
}

export type Writers = ReturnType<typeof prepareWriters>;
