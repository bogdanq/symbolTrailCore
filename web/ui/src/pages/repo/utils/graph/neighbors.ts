import type { FileSlice } from "@/api/files/types";
import { nodeId } from "@/shared/utils/node-id";
import {
  firstFolder,
  inPrefix,
  neighborDirectory,
  parentDirectory,
} from "../prefix";
import type { Door } from "./types";
import type { RepoGraphBuilder } from "./builder";

function neighborKey(
  prefix: string,
  target: string,
  otherRepo: string | null,
): string {
  if (otherRepo !== null) {
    return `${otherRepo}/${firstFolder(target)}`;
  }

  return neighborDirectory(prefix, target);
}

function directoryNode(
  graph: RepoGraphBuilder,
  owner: string,
  target: { repo: string; path: string },
  directory: string,
  label = directory,
): string {
  const id = nodeId(owner, `dir/${directory}`);
  graph.directories.set(id, target);

  graph.addNode({
    id,
    type: "file",
    label,
    repo: target.repo,
    folder: target.path,
  });

  return id;
}

export function neighborGraph(input: {
  repo: string;
  prefix: string;
  files: readonly FileSlice[];
  doors: ReadonlyMap<string, readonly Door[]>;
  graph: RepoGraphBuilder;
}): void {
  const { repo, prefix, files, doors, graph } = input;

  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) continue;

    const sources = doors.get(file.id) ?? [];

    for (const edge of file.out) {
      const targetRepo = edge.repo ?? file.repo;
      const sameRepo = targetRepo === repo;

      if (sameRepo && inPrefix(edge.to, prefix)) continue;

      const directory = neighborKey(
        prefix,
        edge.to,
        sameRepo ? null : targetRepo,
      );

      const neighbor = directoryNode(
        graph,
        repo,
        { repo: targetRepo, path: sameRepo ? directory : firstFolder(edge.to) },
        directory,
      );

      if (sources.length > 0) {
        for (const door of sources)
          graph.addEdge(
            door.id,
            neighbor,
            edge.kind,
          );

        continue;
      }

      const directoryId = parentDirectory(file.id);

      const from = directoryNode(
        graph,
        repo,
        { repo, path: directoryId },
        directoryId,
        directoryId === "" ? "." : directoryId,
      );

      graph.addEdge(
        from,
        neighbor,
        edge.kind,
      );
    }
  }
}
