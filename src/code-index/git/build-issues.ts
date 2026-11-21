/** L5: ключи из message по шаблону. Без шаблона карта пустая. */
import type { GitMap, Issue, IssueMap, IssueTemplate } from "./git-types.ts";

function firstLine(message: string): string {
  const nl = message.indexOf("\n");
  return (nl === -1 ? message : message.slice(0, nl)).trimEnd();
}

function idsInMessage(message: string, re: RegExp): string[] {
  re.lastIndex = 0;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const match of message.matchAll(re)) {
    const id = match[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function buildIssueMap(
  commits: GitMap["commits"],
  issue?: IssueTemplate,
): IssueMap {
  if (!issue) return { issues: {}, commit_issue: {} };
  let re: RegExp;
  try {
    re = new RegExp(issue.re, "g");
  } catch {
    throw new Error(`issue.re: ${issue.re}`);
  }
  const ordered = Object.entries(commits).sort((a, b) => {
    const byAt = a[1].at.localeCompare(b[1].at);
    if (byAt !== 0) return byAt;
    return a[0].localeCompare(b[0]);
  });
  const commit_issue: Record<string, string[]> = {};
  const issues: Record<string, Issue> = {};
  for (const [sha, commit] of ordered) {
    const ids = idsInMessage(commit.message, re);
    if (ids.length === 0) continue;
    commit_issue[sha] = ids;
    const title = firstLine(commit.message);
    for (const id of ids) {
      if (issues[id]) continue;
      issues[id] = {
        id,
        title,
        status: "",
        url: issue.url.replace(/\{id\}/g, id),
      };
    }
  }
  return { issues, commit_issue };
}
