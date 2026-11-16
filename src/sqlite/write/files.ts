/** Строки репозитория, файлы, импорты и экспорты. */
import type { RepoMaps, RepoWriteMeta, RepoSourceSnapshot } from "../types";
import type { Writers } from "./writers";
import {
  contentHashOf,
  fileStampOf,
  headShaOf,
} from "./planning/source-state.ts";

export {
  writeOutEdges,
  writeExportsOf,
  writeEdgesAndExports,
  rewriteEdgesOnly,
  rewriteExportsOnly,
} from "./file-relations.ts";

export function writeRepoRow(
  writers: Writers,
  repoName: string,
  meta: RepoWriteMeta,
  mode: "replace" | "upsert",
  source?: RepoSourceSnapshot,
): void {
  const sha = source ? source.headSha : headShaOf(meta.root);

  if (mode === "replace") {
    writers.deleteRepo.run(repoName);

    writers.insertRepo.run(
      repoName,
      meta.root,
      meta.pkg ?? null,
      meta.at,
      sha,
    );
  }

  else {
    writers.upsertRepo.run(
      repoName,
      meta.root,
      meta.pkg ?? null,
      meta.at,
      sha,
    );
  }
}

export function writeFileRow(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  id: string,
  mode: "insert" | "upsert",
): void {
  const node = maps.fileMap[id];

  if (!node) return;

  const captured = maps.source?.files[id];

  if (maps.source && !captured)
    throw new Error(`Missing captured source version: ${id}`);

  const stamp = captured ?? fileStampOf(node.absPath);

  const row = [
    repoName,
    node.id,
    node.absPath,
    node.tag === "test" ? "test" : null,
    captured ? captured.contentHash : contentHashOf(node.absPath),
    stamp?.size ?? null,
    stamp?.mtimeNs ?? null,
  ] as const;

  if (mode === "insert") writers.insertFile.run(...row);

  else writers.upsertFile.run(...row);
}

export function writeStamps(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) {
    const node = maps.fileMap[id];

    if (!node) continue;

    const captured = maps.source?.files[id];

    if (maps.source && !captured)
      throw new Error(`Missing captured source stamp: ${id}`);

    const stamp = captured ?? fileStampOf(node.absPath);

    if (!stamp) continue;

    writers.updateStamp.run(
      stamp.size,
      stamp.mtimeNs,
      repoName,
      id,
    );
  }
}

export function writeFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds)
    writeFileRow(
      writers,
      repoName,
      maps,
      id,
      "insert",
    );
}

export function deleteMissingFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  prevIds: Iterable<string>,
): string[] {
  const keep = new Set(Object.keys(maps.fileMap));
  const gone: string[] = [];

  for (const id of prevIds) {
    if (keep.has(id)) continue;

    writers.deleteFile.run(repoName, id);
    writers.deleteEdgesTo.run(repoName, id);
    gone.push(id);
  }

  return gone;
}
