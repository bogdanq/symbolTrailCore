/** Связи задач и их метаданные из опубликованного индекса. */
import type { SqlScope } from "../types";

export function sqlIssuePoints(
  sql: SqlScope,
  issueId: string,
): { file: string; symbol: string }[] {
  return sql.db
    .prepare(
      `
    SELECT p.file, p.symbol FROM commit_issue ci
    JOIN sha_point p ON p.repo = ci.repo AND p.sha = ci.sha
    WHERE ci.repo = ? AND ci.issue_id = ?
    ORDER BY ci.sha, p.rowid
  `,
    )
    .all(sql.repo, issueId) as { file: string; symbol: string }[];
}

export function sqlShasForIssue(sql: SqlScope, issueId: string): string[] {
  const rows = sql.db
    .prepare(
      `SELECT DISTINCT sha FROM commit_issue
       WHERE repo = ? AND issue_id = ?
       ORDER BY sha`,
    )
    .all(sql.repo, issueId) as { sha: string }[];

  return rows.map((r) => r.sha);
}

export function sqlIssueById(
  sql: SqlScope,
  id: string,
): { id: string; title: string; status: string; url: string } | undefined {
  return sql.db
    .prepare(
      `SELECT id, title, status, url FROM issue WHERE repo = ? AND id = ?`,
    )
    .get(sql.repo, id) as
    { id: string; title: string; status: string; url: string } | undefined;
}

export function sqlIssueForSha(
  sql: SqlScope,
  sha: string,
): { id: string; title: string; status: string; url: string } | undefined {
  return sql.db
    .prepare(
      `WITH first_link AS (
         SELECT repo, issue_id FROM commit_issue
         WHERE repo = ? AND sha = ? ORDER BY rowid LIMIT 1
       )
       SELECT i.id, i.title, i.status, i.url FROM first_link l
       JOIN issue i ON i.repo = l.repo AND i.id = l.issue_id`,
    )
    .get(sql.repo, sha) as
    { id: string; title: string; status: string; url: string } | undefined;
}
