import type { WriteLifecycle } from "./write-lifecycle.ts";
import {
  hasVectorSearch,
  readFactsMap,
  readFileSkeleton,
  withReadTransaction,
  writeChunkVectors,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { buildChunkMap } from "../../chunk/build-chunks.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { Chunk } from "../../chunk/chunk-types.ts";

const VECTOR_WRITE_ATTEMPTS = 3;

async function currentVectorInputs(
  db: IndexDb,
  repoName: string,
  stale: readonly Chunk[],
) {
  const files = [...new Set(stale.map((chunk) => chunk.file))];
  const selected = new Set(files);

  return withReadTransaction(db, () => ({
    fileMap: Object.fromEntries(
      Object.entries(readFileSkeleton(db, repoName)).filter(([id]) =>
        selected.has(id),
      ),
    ),
    factsMap: readFactsMap(
      db,
      repoName,
      { files },
    ),
  }));
}

function persistVectors(
  db: IndexDb,
  repoName: string,
  chunks: Chunk[],
  lifecycle?: WriteLifecycle,
) {
  lifecycle?.enterWrite?.();

  try {
    return writeChunkVectors(
      db,
      repoName,
      chunks,
    );
  }

  finally {
    lifecycle?.leaveWrite?.();
  }
}

/** После записи индекса: модель и перезапись `chunk_vec`. Без флага `--vectors` не вызывается. */
export async function fillVectors(
  db: IndexDb,
  repoName: string,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  lifecycle?: WriteLifecycle,
): Promise<number> {
  if (!hasVectorSearch(db)) return 0;

  let inputs = { fileMap, factsMap };
  let written = 0;

  for (let attempt = 0; attempt < VECTOR_WRITE_ATTEMPTS; attempt++) {
    const chunkMap = await buildChunkMap({ ...inputs, embed: true });

    const result = persistVectors(
      db,
      repoName,
      chunkMap.chunks,
      lifecycle,
    );

    written += result.written;

    if (result.stale.length === 0) return written;

    if (attempt + 1 === VECTOR_WRITE_ATTEMPTS) break;

    inputs = await currentVectorInputs(
      db,
      repoName,
      result.stale,
    );
  }

  throw new Error(
    `Текст чанков ${repoName} менялся во время вычисления векторов: повторите индексирование`,
  );
}
