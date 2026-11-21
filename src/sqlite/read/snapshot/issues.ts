import type { IssueMap } from "../../../code-index/git";
import type { IndexDb } from "../../open";

function pushAt<T>(groups: Record<string, T[]>, key: string, item: T): void {
  (groups[key] ??= []).push(item);
}

export function readIssues(db: IndexDb, repoName: string): IssueMap {
  const issueMap: IssueMap = { issues: {}, commit_issue: {} };

  const issues = db
    .prepare(
      "SELECT id, title, status, url FROM issue WHERE repo = ? ORDER BY id",
    )
    .all(repoName) as {
    id: string;
    title: string;
    status: string;
    url: string;
  }[];

  for (const row of issues) {
    issueMap.issues[row.id] = {
      id: row.id,
      title: row.title,
      status: row.status,
      url: row.url,
    };
  }

  const links = db
    .prepare(
      "SELECT sha, issue_id FROM commit_issue WHERE repo = ? ORDER BY rowid",
    )
    .all(repoName) as { sha: string; issue_id: string }[];

  for (const row of links)
    pushAt(
      issueMap.commit_issue,
      row.sha,
      row.issue_id,
    );

  return issueMap;
}
