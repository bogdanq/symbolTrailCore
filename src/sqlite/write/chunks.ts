/** Чанки и отложенная запись векторов с сохранением их id. */
import type { Chunk } from "../../code-index/chunk";
import { assertOpenPath, forgetRepo, type IndexDb } from "../open";
import type { RepoMaps } from "../types";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { flushVectorChanges } from "../vec";
import type { Writers } from "./writers";
import { embeddingBlob } from "../vector-codec";

function chunkKey(chunk: Chunk): string {
  return chunk.symbol != null
    ? `${chunk.file}\0${chunk.symbol}`
    : `${chunk.file}\0`;
}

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

    byKey.set(chunkKey(chunk), chunk);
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

export function writeChunkVectors(
  db: IndexDb,
  repoName: string,
  chunks: Chunk[],
): void {
  assertOpenPath(db, repoName);

  const rows = db
    .prepare("SELECT id, file, symbol FROM chunk WHERE repo = ?")
    .safeIntegers()
    .all(repoName) as {
    id: bigint;
    file: string;
    symbol: string | null;
  }[];

  const ids = new Map<string, bigint>();

  for (const row of rows) {
    ids.set(
      row.symbol != null ? `${row.file}\0${row.symbol}` : `${row.file}\0`,
      BigInt(row.id),
    );
  }

  const del = db.prepare("DELETE FROM chunk_vec_pending WHERE chunk_id = ?");

  const ins = db.prepare(
    "INSERT INTO chunk_vec_pending (chunk_id, embedding, repo) VALUES (?, ?, ?)",
  );

  withImmediate(db, () => {
    for (const chunk of chunks) {
      if (chunk.embedding == null) continue;

      const id = ids.get(chunkKey(chunk));

      if (id == null) continue;

      del.run(id);

      ins.run(
        id,
        embeddingBlob(chunk.embedding),
        repoName,
      );
    }

    flushVectorChanges(db);
    publishIndex(db);
  });

  forgetRepo(db, repoName);
}
