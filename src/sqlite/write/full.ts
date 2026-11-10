/** Полная замена содержимого одного репозитория. */
import type { RepoMaps, RepoWriteMeta } from "../types";
import type { Writers } from "./writers";
import { ensureLibs, writeFacts } from "./facts";
import { writeRepoRow, writeFiles, writeEdgesAndExports } from "./files";
import { writeGit, writeIssues } from "./history";
import { writeChunks } from "./chunks";

export function writeFull(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  meta: RepoWriteMeta,
): void {
  const fileIds = Object.keys(maps.fileMap).sort();

  writeRepoRow(
    writers,
    repoName,
    meta,
    "replace",
    maps.source,
  );

  writeFiles(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeEdgesAndExports(
    writers,
    repoName,
    maps,
    fileIds,
  );

  const libIds = ensureLibs(
    writers,
    repoName,
    maps,
  );

  writeFacts(
    writers,
    repoName,
    maps,
    fileIds,
    libIds,
  );

  writeGit(
    writers,
    repoName,
    maps,
  );

  writeIssues(
    writers,
    repoName,
    maps,
  );

  writeChunks(
    writers,
    repoName,
    maps,
  );
}
