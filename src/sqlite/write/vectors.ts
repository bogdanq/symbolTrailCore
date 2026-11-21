/** Запись и синхронизация векторов выполняются в транзакции публикации. */
import type { Chunk } from "../../code-index/chunk";
import type { IndexDb } from "../open";
import { assertOpenPath, forgetRepo } from "../connection/repo-cache.ts";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { vectorExtensionLoaded } from "../connection/vector-extension.ts";
import { embeddingBlob } from "../vector-codec";
import {
  prepareVectorWriters,
  FLUSH_VECTORS_SQL,
} from "./statements/chunks.ts";

/** Вызывается в транзакции: удаление и замена векторов сохраняют id чанков. */
export function flushVectorChanges(db: IndexDb): string[] {
  if (!vectorExtensionLoaded(db)) return [];

  const rows = db
    .prepare("SELECT DISTINCT repo FROM chunk_vec_pending")
    .all() as {
    repo: string;
  }[];

  if (rows.length === 0) return [];

  db.exec(FLUSH_VECTORS_SQL);

  return rows.map((row) => row.repo);
}

/** Отклонённые по тексту или отсутствующие чанки возвращаются для пересчёта. */
export function writeChunkVectors(
  db: IndexDb,
  repoName: string,
  chunks: Chunk[],
): { written: number; stale: Chunk[] } {
  assertOpenPath(db);
  const accepted = new Set<bigint>();
  const stale: Chunk[] = [];

  withImmediate(db, () => {
    const statements = prepareVectorWriters(db);

    for (const chunk of chunks) {
      if (chunk.embedding == null) continue;

      const row =
        chunk.symbol != null
          ? statements.chunkBySymbol.get(
              repoName,
              chunk.file,
              chunk.symbol,
              chunk.text,
            )
          : statements.fileChunk.get(
              repoName,
              chunk.file,
              chunk.text,
            );

      if (!row) {
        stale.push(chunk);

        continue;
      }

      statements.saveVector.run(
        row.id,
        embeddingBlob(chunk.embedding),
        repoName,
      );

      accepted.add(row.id);
    }

    if (accepted.size === 0) return;

    flushVectorChanges(db);
    publishIndex(db);
  });

  if (accepted.size > 0) forgetRepo(db, repoName);

  return { written: accepted.size, stale };
}
