/** Запись фактов и обновление разрешения с сохранением id. */
import type { RepoMaps } from "../types";
import type { Fact } from "../../code-index/fact-graph";
import type { Writers } from "./writers";
import { createLibResolver } from "./fact-libraries";
import { factValues } from "./fact-values";
import { createFactLinks } from "./fact-links";
import { FACT_INSERT_COLUMNS } from "./statements/facts.ts";
import { createInsertBatch, INSERT_BATCH_ROWS } from "./insert-batch";

export { loadLibIds, ensureLibs } from "./fact-libraries";
export { rewriteResolutionOnly } from "./resolution";

const MAX_ROWID = BigInt("9223372036854775807");

function factBatchLimit(
  writers: Writers,
  maps: RepoMaps,
  fileIds: string[],
): number {
  const maximum =
    writers.db
      .prepare<[], { id: bigint | null }>("SELECT MAX(id) AS id FROM fact_data")
      .safeIntegers()
      .get()?.id ?? BigInt(0);

  let count = BigInt(0);

  for (const id of fileIds)
    count += BigInt(maps.factsMap[id]?.facts.length ?? 0);

  // На границе ROWID SQLite выбирает свободный ID случайно: связываем по одному.
  return maximum < 0 || maximum + count > MAX_ROWID ? 1 : INSERT_BATCH_ROWS;
}

export function writeFacts(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
  libIds: Map<string, bigint>,
): void {
  const resolveLib = createLibResolver(maps.libs ?? [], libIds);
  const pending: Fact[] = [];

  const links = createFactLinks(
    writers,
    repoName,
    resolveLib,
  );

  const batch = createInsertBatch(
    writers.db,
    "fact_data",
    FACT_INSERT_COLUMNS,
    (lastId) => {
      links.insert(lastId, pending);
      pending.length = 0;
    },
    factBatchLimit(
      writers,
      maps,
      fileIds,
    ),
  );

  for (const id of fileIds) {
    const facts = maps.factsMap[id]?.facts ?? [];
    const fileId = writers.dictionary.file(repoName, id);

    for (const fact of facts) {
      writers.references?.beginFact();

      pending.push(fact);

      batch.add(
        factValues(
          writers,
          repoName,
          fileId,
          fact,
          resolveLib(fact),
        ),
      );
    }
  }

  batch.flush();
  links.flush();
}
