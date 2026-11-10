/** Один последовательный проход по всем фрагментам запроса с ограничением ресурсов. */
import { performance } from "node:perf_hooks";
import { setImmediate } from "node:timers/promises";
import type { ProfileWorkload } from "./workload.ts";
import {
  readReply,
  requireCondition,
  responseLength,
  type Progress,
} from "./delivery-reply.ts";

const RESPONSE_CHARS = 16_000;
const KIB_BYTES = 1024;

type PendingQuery = { ordinal: number; query: Record<string, unknown> };

export async function measureChain(
  workload: ProfileWorkload,
  maxPages: number,
  rssLimitBytes: number,
  collectGarbage: () => Promise<void>,
) {
  let pending: PendingQuery[] = workload.queries.map((query, ordinal) => ({
    ordinal,
    query,
  }));

  const progress = new Map<number, Progress>(
    pending.map(({ ordinal }) => [ordinal, { offset: 0 }]),
  );

  const before = process.memoryUsage();
  const buildsBefore = workload.modelBuilds();
  const cacheBefore = workload.cacheStats();
  const cpuBefore = process.cpuUsage();
  const started = performance.now();
  const continuationMs: number[] = [];
  const pageShownChars: number[] = [];
  let firstMs = 0;
  let pages = 0;
  let deliveredChars = 0;
  let rssLimitReached = false;

  while (pending.length && pages < maxPages) {
    // Отдельный оборот цикла событий даёт Node выполнить NAPI-финализаторы.
    await setImmediate();

    const queries = pending.map(({ query }) => query);

    const pageStarted = performance.now();
    const replies = await workload.run(queries);
    const pageMs = performance.now() - pageStarted;

    if (!pages) firstMs = pageMs;

    else continuationMs.push(pageMs);

    pages++;

    requireCondition(
      replies.length === pending.length,
      "Unexpected response count",
    );

    requireCondition(
      responseLength(replies) <= RESPONSE_CHARS,
      "Response exceeds its character budget",
    );

    const next: PendingQuery[] = [];
    let shownChars = 0;

    for (const [index, reply] of replies.entries()) {
      const request = pending[index]!;
      const state = progress.get(request.ordinal)!;
      const part = readReply(reply, state);

      requireCondition(
        state.total !== undefined && state.total >= workload.sourceChars,
        "The logical reply does not include the expected source fixture",
      );

      deliveredChars += part.shown;
      shownChars += part.shown;

      if (part.next) next.push({ ordinal: request.ordinal, query: part.next });
    }

    pageShownChars.push(shownChars);
    pending = next;

    if (process.memoryUsage.rss() > rssLimitBytes) {
      rssLimitReached = true;

      break;
    }
  }

  // Полное время включает клиентский разбор и обороты цикла событий, но не GC после цепочки.
  const totalMs = performance.now() - started;
  const cpu = process.cpuUsage(cpuBefore);
  const after = process.memoryUsage();
  const maxRssBytes = process.resourceUsage().maxRSS * KIB_BYTES;
  const modelBuilds = workload.modelBuilds() - buildsBefore;
  const cacheAfter = workload.cacheStats();
  const complete = pending.length === 0 && !rssLimitReached;

  const stopReason = rssLimitReached
    ? "rss-limit"
    : complete
      ? "complete"
      : "page-limit";

  await collectGarbage();

  return {
    firstMs,
    continuationMs,
    totalMs,
    cpuUserMs: cpu.user / 1000,
    cpuSystemMs: cpu.system / 1000,
    pages,
    deliveredChars,
    pageShownChars,
    logicalChars: [...progress.values()].map(({ total }) => total),
    complete,
    truncated: !complete,
    stopReason,
    before,
    after,
    afterGc: process.memoryUsage(),
    maxRssBytes,
    modelBuilds,
    preparedBuilds: cacheAfter.builds - cacheBefore.builds,
    preparedHits: cacheAfter.hits - cacheBefore.hits,
    preparedCacheBytes: cacheAfter.bytes,
  };
}
