import type { ChildProcess } from "node:child_process";
import type { Worker } from "node:worker_threads";
import { appendSemanticCleanupError } from "../../../fact-graph/semantic/errors.ts";
import type { ResolveProfile } from "../profile.ts";
import { closeWorker } from "../worker-process.ts";
import { closeSemanticThread } from "../thread-process.ts";

/** Ошибка выполнения сохраняется и дополняется ошибками обязательного закрытия. */
export class PoolLifecycle {
  private readonly startupStarted = performance.now();
  private resolveStarted: number | undefined;
  private failure: { error: unknown } | undefined;

  constructor(private readonly profile: ResolveProfile | undefined) {}

  startResolving(): void {
    this.resolveStarted = performance.now();

    if (this.profile) {
      this.profile.workerStartupMs = this.resolveStarted - this.startupStarted;
    }
  }

  finishResolving(): void {
    if (this.profile && this.resolveStarted !== undefined) {
      this.profile.resolveWallMs = performance.now() - this.resolveStarted;
    }
  }

  fail(error: unknown): void {
    this.failure = {
      error: this.failure
        ? appendSemanticCleanupError(this.failure.error, error)
        : error,
    };
  }

  closeInline(close: () => void): void {
    const started = performance.now();

    try {
      close();
    }

    catch (error) {
      this.fail(error);
    }

    finally {
      if (this.profile) this.profile.shutdownMs = performance.now() - started;
    }

    this.throwIfFailed();
  }

  async closeWorkers(workers: ChildProcess[]): Promise<void> {
    const started = performance.now();
    const closed = await Promise.allSettled(workers.map(closeWorker));

    if (this.profile) this.profile.shutdownMs = performance.now() - started;

    for (const result of closed) {
      if (result.status === "rejected") this.fail(result.reason);
    }

    this.throwIfFailed();
  }

  async closeThreads(workers: Worker[], force: boolean): Promise<void> {
    const started = performance.now();

    const closed = await Promise.allSettled(
      workers.map((worker) => closeSemanticThread(worker, force)),
    );

    if (this.profile) this.profile.shutdownMs = performance.now() - started;

    for (const result of closed) {
      if (result.status === "rejected") this.fail(result.reason);
    }

    this.throwIfFailed();
  }

  private throwIfFailed(): void {
    if (this.failure) throw this.failure.error;
  }
}
