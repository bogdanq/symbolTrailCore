/** Долгоживущие исполнители доступны только внутри владеющей ими команды. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { WarmSemanticPool } from "./warm-pool.ts";

const pools = new AsyncLocalStorage<WarmSemanticPool>();

export function warmSemanticPool(): WarmSemanticPool | undefined {
  return pools.getStore();
}

export function withWarmSemanticPool<T>(
  pool: WarmSemanticPool,
  run: () => T,
): T {
  return pools.run(pool, run);
}
