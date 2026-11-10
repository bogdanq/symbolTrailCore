/** Полная замена производных слоёв только у изменённых файлов. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { writeFileRow, writeOutEdges, writeExportsOf } from "./files";
import { writeFacts } from "./facts";
import { writeDeclLinesForFiles } from "./history";
import { writeChunksForFiles } from "./chunks";

export function replaceFileLayers(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
  libIds: Map<string, bigint>,
): void {
  for (const id of fileIds) {
    writers.deleteFacts.run(repoName, id);
    writers.deleteEdgesFrom.run(repoName, id);
    writers.deleteExports.run(repoName, id);
    writers.deleteChunks.run(repoName, id);
    writers.deleteDeclLinesFile.run(repoName, id);

    writeFileRow(
      writers,
      repoName,
      maps,
      id,
      "upsert",
    );
  }

  writeOutEdges(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeExportsOf(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeFacts(
    writers,
    repoName,
    maps,
    fileIds,
    libIds,
  );

  writeChunksForFiles(
    writers,
    repoName,
    maps,
    fileIds,
  );

  writeDeclLinesForFiles(
    writers,
    repoName,
    maps,
    fileIds,
  );
}
