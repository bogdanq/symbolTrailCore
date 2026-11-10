/** Снимок без истории и чанков для проверок числа SQL-чтений. */
import { project } from "../card/fixture.ts";

export function performanceGraph(files: Parameters<typeof project>[0]) {
  const graph = project(files);

  graph.repo = "app";
  graph.gitMap = { commits: {}, blame: {}, decl_lines: {}, sha_points: {} };
  graph.issueMap = { issues: {}, commit_issue: {} };
  graph.chunkMap = { chunks: [] };

  return graph;
}
