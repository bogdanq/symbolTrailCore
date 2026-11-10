import { enterWrite, leaveWrite } from "../../../cli/shutdown.ts";
import {
  hasVectorSearch,
  writeChunkVectors,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { buildChunkMap } from "../../chunk/build-chunks.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";

/** После записи индекса: модель и перезапись `chunk_vec`. Без флага `--vectors` не вызывается. */
export async function fillVectors(
  db: IndexDb,
  repoName: string,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
): Promise<number> {
  if (!hasVectorSearch(db)) return 0;

  const chunkMap = await buildChunkMap({ fileMap, factsMap, embed: true });
  enterWrite();

  try {
    writeChunkVectors(
      db,
      repoName,
      chunkMap.chunks,
    );
  }

  finally {
    leaveWrite();
  }

  return chunkMap.chunks.length;
}
