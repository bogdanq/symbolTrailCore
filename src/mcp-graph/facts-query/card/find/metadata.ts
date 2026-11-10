/** Метаданные найденной задачи или коммита не добавляют поисковых точек. */
import { asIndex, graphsForRepo } from "../../../load.ts";
import { commitBySha, issueById } from "../../../store/index.ts";
import type { GraphData, QuerySource, SearchHit } from "../../../types.ts";
import type { RepoSection } from "../shared/repo.ts";
import type { FindArgs } from "./model.ts";

function commitLine(graph: GraphData, sha: string): string | undefined {
  const commit = commitBySha(graph, sha.trim());

  if (!commit) return undefined;

  const date = /^\d{4}-\d{2}-\d{2}/.test(commit.at)
    ? commit.at.slice(0, 10)
    : commit.at;

  const message = commit.message.replace(/\s+/g, " ").trim();

  return `${commit.author}  ${date}  ${message}`;
}

function issueBanner(graph: GraphData, args: FindArgs): string | undefined {
  const id = args.issue?.trim();

  if (!id) return undefined;

  const issue = issueById(graph, id);

  if (!issue?.title) return undefined;

  return `${issue.id} ${issue.title.replace(/\s+/g, " ").trim()}`;
}

function metadataLine(graph: GraphData, args: FindArgs): string | undefined {
  if (args.issue) return issueBanner(graph, args);

  if (args.sha && !args.name && !args.q) return commitLine(graph, args.sha);

  return undefined;
}

export function findMetadataSections(
  src: QuerySource,
  args: FindArgs,
  hits: readonly SearchHit[],
): RepoSection[] {
  if (!args.issue && (!args.sha || args.name || args.q)) return [];

  const repos = new Set(hits.map((hit) => hit.repo));

  const graphs = graphsForRepo(asIndex(src), args.repo).filter((graph) =>
    repos.has(graph.repo),
  );

  const sections: RepoSection[] = [];

  for (const graph of graphs) {
    const line = metadataLine(graph, args);

    if (line === undefined) continue;

    sections.push({ repo: graph.repo, lines: [line] });
  }

  return sections;
}
