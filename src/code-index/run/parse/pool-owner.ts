/** Пул синтаксиса принадлежит команде; отмена и нехватка памяти освобождают его целиком. */
import { AsyncLocalStorage } from "node:async_hooks";
import Piscina from "piscina";
import { jobCap, workerExecArgv } from "../jobs/pool.ts";
import { runtimeEntry } from "../../../runtime-entry.ts";
import type {
  WorkerJob,
  WorkerResult,
  WorkerWireResult,
} from "./worker-protocol.ts";

const IDLE_MS = 30_000;
const INITIAL_WORKER_BYTES = 16 * 1024 * 1024;
const owners = new AsyncLocalStorage<ParsePoolOwner>();

export class ParsePoolOwner {
  private pool: Piscina<WorkerJob, WorkerWireResult> | undefined;
  private readonly memory = new Map<number, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  private closing: Promise<void> | undefined;
  private closingBytes = 0;
  private idleFailure: unknown;

  constructor(private readonly retain = true) {}

  get bytes(): number {
    let total = this.closingBytes;

    for (const worker of this.pool?.threads ?? [])
      total += this.memory.get(worker.threadId) ?? INITIAL_WORKER_BYTES;

    return total;
  }

  observe(result: Pick<WorkerResult, "usage">): void {
    if (result.usage)
      this.memory.set(result.usage.threadId, result.usage.bytes);
  }

  async acquire(
    workers: number,
  ): Promise<Piscina<WorkerJob, WorkerWireResult>> {
    if (this.busy) throw new Error("Parse pool is already in use");

    this.busy = true;

    try {
      clearTimeout(this.timer);
      await this.closing;

      if (this.idleFailure) throw this.idleFailure;

      if (this.pool && this.pool.maxThreads < workers) await this.close();

      this.pool ??= new Piscina<WorkerJob, WorkerWireResult>({
        filename: runtimeEntry(
          // @ts-ignore — настройки CommonJS, выполнение через ESM.
          import.meta.url,
          "./worker-bootstrap.mjs",
          "./parse-worker.mjs",
        ).href,
        minThreads: workers,
        maxThreads: Math.max(workers, jobCap()),
        idleTimeout: IDLE_MS,
        concurrentTasksPerWorker: 1,
        execArgv: workerExecArgv(),
      });

      return this.pool;
    }

    catch (error) {
      this.busy = false;

      throw error;
    }
  }

  async release(success: boolean): Promise<void> {
    this.busy = false;

    if (!success || !this.retain) await this.close();

    else {
      this.timer = setTimeout(() => {
        void this.close().catch((error: unknown) => {
          this.idleFailure = error;
        });
      }, IDLE_MS);

      this.timer.unref();
    }
  }

  async trim(): Promise<void> {
    if (!this.busy) await this.close();
  }

  async close(): Promise<void> {
    clearTimeout(this.timer);
    const pool = this.pool;
    const bytes = this.bytes;
    this.pool = undefined;
    this.memory.clear();

    if (pool) {
      this.closingBytes = bytes;

      this.closing = Promise.resolve()
        .then(() => pool.destroy())
        .finally(() => {
          this.closingBytes = 0;
        });

      await this.closing;
    }

    else await this.closing;
  }
}

export function withParsePool<T>(owner: ParsePoolOwner, action: () => T): T {
  return owners.run(owner, action);
}

export function parsePoolOwner(): ParsePoolOwner | undefined {
  return owners.getStore();
}
