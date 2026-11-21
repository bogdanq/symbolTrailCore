import type { OutEdge } from "../../../code-index/file-graph";
import type { IndexDb } from "../../open";
import type { RepoMaps } from "../../types";
import { attachExports } from "../exports";
import { incomingEdge, outgoingEdge } from "./edges";
import { readFileNodes } from "./nodes";
import { readEdgeGroups } from "./rows";

export function readFileSkeleton(
  db: IndexDb,
  repo: string,
): RepoMaps["fileMap"] {
  const files = readFileNodes(db, repo);

  for (const { row, specs } of readEdgeGroups(
    db,
    repo,
    true,
  )) {
    if (row.repo === repo && files[row.from_file]) {
      files[row.from_file].out.push(outgoingEdge(row, specs));
    }

    const incoming =
      row.to_repo === repo || (row.to_repo == null && row.repo === repo);

    if (incoming && files[row.to_file]) {
      files[row.to_file].in.push(
        incomingEdge(
          row,
          specs,
          repo,
        ),
      );
    }
  }

  attachExports(
    db,
    repo,
    files,
  );

  return files;
}

export function readOutgoingEdges(
  db: IndexDb,
  repo: string,
): Record<string, OutEdge[]> {
  const outgoing: Record<string, OutEdge[]> = {};

  for (const { row, specs } of readEdgeGroups(
    db,
    repo,
    false,
  )) {
    (outgoing[row.from_file] ??= []).push(outgoingEdge(row, specs));
  }

  return outgoing;
}
