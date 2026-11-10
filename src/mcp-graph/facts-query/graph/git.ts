/** include git/issue: соседние ключи конверта, не sites. */
import { commitBySha, declLines, issueForSha } from "../../store";
import type { FactsEnvelope, FactsQuery, GraphData } from "../../types";
import { gitCard, historyCardsForOf, shaCoveringLines } from "./git-history";

export function attachGitIssue(
  graph: GraphData,
  q: FactsQuery,
  env: FactsEnvelope,
): FactsEnvelope {
  const wantGit = q.include?.includes("git") === true;
  const wantIssue = q.include?.includes("issue") === true;

  if (!wantGit && !wantIssue) return env;

  if (!env.of) return env;

  const decl = env.of.symbol ? declLines(graph, env.of.symbol) : undefined;

  const sha = decl
    ? shaCoveringLines(
        graph,
        decl.file,
        decl.line_start,
        decl.line_end,
        q.line ?? env.of.line,
      )
    : undefined;

  if (!sha) {
    // Отсутствие blame в снимке не подтверждает актуальность рабочего дерева.
    if (wantGit && decl && !graph.sql) env.git = { stale: "working-tree" };

    return env;
  }

  if (wantGit) {
    const commit = commitBySha(graph, sha);

    if (commit) {
      env.git = gitCard(sha, commit);
      const history = historyCardsForOf(graph, env.of);

      if (history.length) env.git.history = history;

      if (graph.dirtyFiles?.includes(env.of.file) === true) {
        env.git.stale = "working-tree";
      }
    }
  }

  if (wantIssue) {
    const card = issueForSha(graph, sha);

    if (card) {
      env.issue = { id: card.id, title: card.title };

      if (card.status) env.issue.status = card.status;

      if (card.url) env.issue.url = card.url;
    }
  }

  return env;
}
