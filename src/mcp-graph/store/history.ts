/** История Git и связанные задачи одного снимка. */
import {
  sqlIssueById,
  sqlIssueForSha,
  sqlShaPoints,
  sqlShasForIssue,
  sqlIssuePoints,
} from "../../sqlite/store";
import type { GraphData } from "../types";

export { areaBlameCounts, blameAtLine, blameShas } from "./git-blame";
export { declLines, declRangesOfFile } from "./declaration-ranges";
export { commitBySha, prefetchCommits } from "./git-commits";

export function shaPoints(
  graph: GraphData,
  sha: string,
): { file: string; symbol: string }[] {
  if (graph.sql) return sqlShaPoints(graph.sql, sha);

  return graph.gitMap?.sha_points[sha] ?? [];
}

export function shasForIssue(graph: GraphData, issueId: string): string[] {
  if (graph.sql) return sqlShasForIssue(graph.sql, issueId);

  const commitIssue = graph.issueMap?.commit_issue;

  if (!commitIssue) return [];

  const out: string[] = [];

  for (const [sha, ids] of Object.entries(commitIssue)) {
    if (ids.includes(issueId)) out.push(sha);
  }

  return out;
}

export function issuePoints(
  graph: GraphData,
  issueId: string,
): { file: string; symbol: string }[] {
  if (graph.sql) return sqlIssuePoints(graph.sql, issueId);

  return shasForIssue(graph, issueId).flatMap((sha) => shaPoints(graph, sha));
}

export function issueById(graph: GraphData, id: string) {
  if (graph.sql) return sqlIssueById(graph.sql, id);

  return graph.issueMap?.issues[id];
}

export function issueForSha(graph: GraphData, sha: string) {
  if (graph.sql) return sqlIssueForSha(graph.sql, sha);

  const issueId = graph.issueMap?.commit_issue[sha]?.[0];

  return issueId ? graph.issueMap?.issues[issueId] : undefined;
}
