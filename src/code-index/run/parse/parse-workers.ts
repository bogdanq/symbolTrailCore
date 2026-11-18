/** Один Piscina-пул на весь список файлов; ошибка завершает стадию без повтора. */
import { mapPool } from "../jobs/pool.ts";
import { runSignal } from "../jobs/cancellation.ts";
import { ParseProfile } from "./parse-profile.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";
import { ParsePoolOwner, parsePoolOwner } from "./pool-owner.ts";
import { ParseWorkerBatch } from "./worker-batch.ts";
import { warmSemanticPool } from "../resolve/pool/warm-scope.ts";

export async function parseWithWorkers(
  files: readonly WorkerJob[],
  workers: number,
  onFile: (result: WorkerResult) => void,
): Promise<void> {
  const signal = runSignal();
  signal?.throwIfAborted();

  if (files.length === 0) return;

  const profile =
    process.env.FILEGRAPH_PROFILE === "1"
      ? new ParseProfile(workers, files.length)
      : undefined;

  const warm = warmSemanticPool();

  if (warm) await warm.preparePass(workers);

  signal?.throwIfAborted();
  const owner = parsePoolOwner() ?? new ParsePoolOwner(false);
  const pool = await owner.acquire(workers);
  const batch = new ParseWorkerBatch({ pool, owner, signal, profile });
  let success = false;

  try {
    signal?.throwIfAborted();

    await mapPool(
      files,
      workers,
      async (file) => {
        const result = await batch.run(file);
        onFile(result);
      },
    );

    profile?.resultsReady();
    success = true;
  }

  catch (error) {
    signal?.throwIfAborted();

    throw error;
  }

  finally {
    await batch.close(success);
  }

  signal?.throwIfAborted();
}
