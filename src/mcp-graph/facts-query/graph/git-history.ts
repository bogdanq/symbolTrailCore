/** Выбор коммита диапазона и ограниченная история объявления. */
import type { GitCommit } from "../../../code-index/git";
import {
  blameAtLine,
  blameShas,
  commitBySha,
  declLines,
  prefetchCommits,
} from "../../store";
import type { FactPoint, GitCard, GraphData } from "../../types";

const GIT_HISTORY_CAP = 40;

export function gitCard(sha: string, commit: GitCommit): GitCard {
  return { sha, author: commit.author, at: commit.at, message: commit.message };
}

function newestSha(graph: GraphData, covering: string[]): string | undefined {
  prefetchCommits(graph, covering);

  let best = covering[0];

  if (!best) return undefined;

  let bestAt = commitBySha(graph, best)?.at ?? "";

  for (const sha of covering) {
    const at = commitBySha(graph, sha)?.at ?? "";

    if (at > bestAt) {
      best = sha;
      bestAt = at;
    }
  }

  return best;
}

export function shaCoveringLines(
  graph: GraphData,
  file: string,
  lineStart: number,
  lineEnd: number,
  preferLine: number,
): string | undefined {
  const covering = blameShas(
    graph,
    file,
    lineStart,
    lineEnd,
  );

  if (covering.length === 0) return undefined;

  if (covering.length === 1) return covering[0];

  const atLine = blameAtLine(
    graph,
    file,
    preferLine,
  );

  if (atLine && covering.includes(atLine)) return atLine;

  return newestSha(graph, covering);
}

export function historyCardsForOf(graph: GraphData, of: FactPoint): GitCard[] {
  if (!of.symbol) return [];

  const decl = declLines(graph, of.symbol);

  if (!decl) return [];

  const cards: GitCard[] = [];

  const shas = blameShas(
    graph,
    decl.file,
    decl.line_start,
    decl.line_end,
  );

  prefetchCommits(graph, shas);

  for (const sha of shas) {
    const commit = commitBySha(graph, sha);

    if (!commit) continue;

    cards.push(gitCard(sha, commit));
  }

  cards.sort(
    (a, b) =>
      (b.at ?? "").localeCompare(a.at ?? "") ||
      (a.sha ?? "").localeCompare(b.sha ?? ""),
  );

  return cards.slice(0, GIT_HISTORY_CAP);
}
