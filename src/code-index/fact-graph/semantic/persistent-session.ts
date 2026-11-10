/** Живой API принадлежит одному исполнителю; внешний scope задаёт время его удержания. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Node } from "../../file-graph/types.ts";
import type { TscWorld } from "./world.ts";
import type { TscProjectScope } from "./persistent-session/entry.ts";
import { PersistentTscSessions } from "./persistent-session/pool.ts";

export { PersistentTscSessions } from "./persistent-session/pool.ts";

export type {
  TscProjectScope,
  SessionStatistics,
} from "./persistent-session/entry.ts";

const legacy = new PersistentTscSessions(Infinity);
const pools = new AsyncLocalStorage<PersistentTscSessions>();

export function withPersistentTscSessions<T>(
  pool: PersistentTscSessions,
  run: () => T,
): T {
  return pools.run(pool, run);
}

export function persistentTscSessionsEnabled(): boolean {
  return (
    pools.getStore() !== undefined ||
    process.env.FILEGRAPH_PERSISTENT_TS === "1"
  );
}

export function closePersistentTscSessions(): void {
  (pools.getStore() ?? legacy).close();
}

export function preparePersistentTscRun(
  changedPaths: readonly string[],
  rebuild: boolean,
): void {
  if (rebuild || changedPaths.some((file) => !/\.[cm]?[jt]sx?$/i.test(file)))
    closePersistentTscSessions();
}

export function persistentSession(
  root: string,
  _fileMap: Record<string, Node>,
  world?: TscWorld,
  scope?: TscProjectScope,
) {
  return (pools.getStore() ?? legacy).open(
    root,
    world,
    scope,
  );
}
