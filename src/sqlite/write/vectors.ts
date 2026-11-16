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

export function writeChunkVectors(
  db: IndexDb,
  repoName: string,
  chunks: Chunk[],
): void {
  assertOpenPath(db);

  withImmediate(db, () => {
    const statements = prepareVectorWriters(db);
    const rows = statements.chunkIds.all(repoName);

    const ids = new Map(
      rows.map((row) => [`${row.file}\0${row.symbol ?? ""}`, row.id]),
    );

    for (const chunk of chunks) {
      if (chunk.embedding == null) continue;

      const id = ids.get(`${chunk.file}\0${chunk.symbol ?? ""}`);

      if (id == null) continue;

      statements.saveVector.run(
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
