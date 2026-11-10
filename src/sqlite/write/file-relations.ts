/** Запись связей и экспортируемых адресов файлов. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";

export function writeOutEdges(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) {
    const node = maps.fileMap[id];

    if (!node) continue;

    for (const edge of node.out) {
      const info = writers.insertEdge.run(
        repoName,
        node.id,
        edge.to,
        edge.kind,
        edge.line ?? null,
        edge.repo ?? null,
        edge.sideEffect ? 1 : null,
        edge.importRange ? JSON.stringify(edge.importRange) : null,
      );

      const edgeId = info.lastInsertRowid;
      const { nameLine } = edge;

      edge.specifiers.forEach((name, ord) => {
        const line =
          nameLine && Object.prototype.hasOwnProperty.call(nameLine, name)
            ? (nameLine[name] ?? null)
            : null;

        writers.insertSpec.run(
          edgeId,
          ord,
          name,
          line,
        );
      });
    }
  }
}

export function writeExportsOf(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) {
    const node = maps.fileMap[id];

    if (!node) continue;

    for (const [name, site] of Object.entries(node.exports)) {
      writers.insertExport.run(
        repoName,
        node.id,
        name,
        site.file,
        site.line,
        site.offset ?? null,
      );
    }
  }
}

export function writeEdgesAndExports(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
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
}

export function rewriteEdgesOnly(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) writers.deleteEdgesFrom.run(repoName, id);

  writeOutEdges(
    writers,
    repoName,
    maps,
    fileIds,
  );
}

export function rewriteExportsOnly(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  for (const id of fileIds) writers.deleteExports.run(repoName, id);

  writeExportsOf(
    writers,
    repoName,
    maps,
    fileIds,
  );
}
