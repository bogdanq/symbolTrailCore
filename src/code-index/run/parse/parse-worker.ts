/** Один файл общей очереди; tree-sitter и запросы переиспользуются внутри потока. */
import { parseFileSync } from "./parse-file.ts";
import type { WorkerJob, WorkerWireResult } from "./worker-protocol.ts";
import { getHeapStatistics } from "node:v8";
import { threadId } from "node:worker_threads";
import { move, transferableSymbol, valueSymbol } from "piscina";
import { encodeParsedBody } from "../transport/parsed-body.ts";

export default function parseWorker(job: WorkerJob): ReturnType<typeof move> {
  const start = performance.now();

  const parsed = parseFileSync(
    job.absPath,
    job.fileId,
    job.source,
  );

  // Zlib оставляет запас в backing-буфере; воркер отдаёт отдельную точную область.
  const body = Uint8Array.from(encodeParsedBody(parsed));
  const { facts, scopes, ...metadata } = parsed;
  const memory = getHeapStatistics();

  const result: WorkerWireResult = {
    repo: job.repo,
    parsed: metadata,
    body,
    elapsedMs: performance.now() - start,
    usage: {
      threadId,
      bytes: memory.total_heap_size + memory.external_memory,
    },
  };

  return move({
    [transferableSymbol]: body.buffer,
    [valueSymbol]: result,
  });
}
