/** Холодный и повторные замеры с одинаковыми условиями сборки мусора. */
import { setImmediate } from "node:timers/promises";
import type { ProfileWorkload } from "./workload.ts";
import { measureChain } from "./delivery-chain.ts";
import { requireCondition } from "./delivery-reply.ts";

const KIB_BYTES = 1024;
const DEFAULT_MAX_RSS_BYTES = 2 * 1024 ** 3;

export async function measureWorkload(
  workload: ProfileWorkload,
  options: { repeats: number; maxPages: number; maxRssBytes?: number },
) {
  requireCondition(
    Number.isInteger(options.repeats) && options.repeats >= 0,
    "repeats must be a nonnegative integer",
  );

  requireCondition(
    Number.isInteger(options.maxPages) && options.maxPages > 0,
    "maxPages must be a positive integer",
  );

  requireCondition(
    workload.queries.length > 0,
    "A workload must contain queries",
  );

  const rssLimitBytes = options.maxRssBytes ?? DEFAULT_MAX_RSS_BYTES;

  requireCondition(
    Number.isSafeInteger(rssLimitBytes) && rssLimitBytes > 0,
    "maxRssBytes must be a positive safe integer",
  );

  const gc = global.gc;

  requireCondition(gc, "Run the profiler with --expose-gc");

  const collectGarbage = async () => {
    gc();
    await setImmediate();
    gc();
    await setImmediate();
  };

  await collectGarbage();

  const baseline = {
    memory: process.memoryUsage(),
    maxRssBytes: process.resourceUsage().maxRSS * KIB_BYTES,
  };

  const cold = await measureChain(
    workload,
    options.maxPages,
    rssLimitBytes,
    collectGarbage,
  );

  const warm: Awaited<ReturnType<typeof measureChain>>[] = [];
  let rssLimitReached = cold.stopReason === "rss-limit";

  for (let repeat = 0; repeat < options.repeats && !rssLimitReached; repeat++) {
    const sample = await measureChain(
      workload,
      options.maxPages,
      rssLimitBytes,
      collectGarbage,
    );

    warm.push(sample);
    rssLimitReached = sample.stopReason === "rss-limit";
  }

  return {
    sourceBytes: workload.sourceBytes,
    sourceChars: workload.sourceChars,
    queries: workload.queries.length,
    baseline,
    cold,
    warm,
  };
}
