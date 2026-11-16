/** Чанки и отложенная запись векторов с сохранением их id. */
import type { Chunk } from "../../code-index/chunk";
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { embeddingBlob } from "../vector-codec";

export function writeChunksForFiles(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
): void {
  const want = new Set(fileIds);
  const byKey = new Map<string, Chunk>();

  for (const chunk of maps.chunkMap.chunks) {
    if (!want.has(chunk.file)) continue;

    byKey.set(`${chunk.file}\0${chunk.symbol ?? ""}`, chunk);
  }

  for (const chunk of byKey.values()) {
    const info = writers.insertChunk.run(
      repoName,
      chunk.file,
      chunk.symbol ?? null,
      chunk.line,
      chunk.span_start,
      chunk.span_end,
      chunk.text,
    );

    if (chunk.embedding == null) continue;

    // Журнал сохраняет вектор до доступности sqlite-vec.
    writers.insertChunkVec.run(
      BigInt(info.lastInsertRowid),
      embeddingBlob(chunk.embedding),
      repoName,
    );
  }
}

export function writeChunks(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
): void {
  writeChunksForFiles(
    writers,
    repoName,
    maps,
    Object.keys(maps.fileMap),
  );
}
