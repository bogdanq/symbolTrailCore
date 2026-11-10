/** Один файл общей очереди; tree-sitter и запросы переиспользуются внутри потока. */
import { parseFileSync } from "./parse-file.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";
import { getHeapStatistics } from "node:v8";
import { threadId } from "node:worker_threads";

export default function parseWorker(job: WorkerJob): WorkerResult {
  const start = performance.now();

  const parsed = parseFileSync(
    job.absPath,
    job.fileId,
    job.source,
  );

  const memory = getHeapStatistics();

  return {
    repo: job.repo,
    parsed,
    elapsedMs: performance.now() - start,
    usage: {
      threadId,
      bytes: memory.total_heap_size + memory.external_memory,
    },
  };
}
