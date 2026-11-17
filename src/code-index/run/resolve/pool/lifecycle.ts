import type { ChildProcess } from "node:child_process";
import type { Worker } from "node:worker_threads";
import { appendSemanticCleanupError } from "../../../fact-graph/semantic/errors.ts";
import type { ResolveProfile } from "../profile.ts";
import { closeWorker } from "../worker-process.ts";
import { closeSemanticThread } from "../thread-process.ts";

/** Ошибка выполнения сохраняется и дополняется ошибками обязательного закрытия. */
export class PoolLifecycle {
  private startupStarted = performance.now();
  private resolveStarted: number | undefined;
  private resolveFinished = false;
  private shutdownStarted: number | undefined;
  private failure: { error: unknown } | undefined;

  constructor(private readonly profile: ResolveProfile | undefined) {}

  /** Для warm-пула ожидание вместимости учитывается отдельно от готовности потоков. */
  startWorkers(): void {
    this.startupStarted = performance.now();
  }

  startResolving(): void {
    if (this.resolveStarted !== undefined) return;

    this.resolveStarted = performance.now();

    if (this.profile) {
      this.profile.workerStartupMs = this.resolveStarted - this.startupStarted;
    }
  }

  finishResolving(): void {
    if (this.resolveFinished) return;

    this.resolveFinished = true;

    if (this.profile && this.resolveStarted !== undefined) {
      this.profile.resolveWallMs = performance.now() - this.resolveStarted;
    }
  }

  startShutdown(): void {
    this.finishResolving();
    this.shutdownStarted ??= performance.now();
  }

  finishShutdown(): void {
    if (this.profile && this.shutdownStarted !== undefined)
      this.profile.shutdownMs = performance.now() - this.shutdownStarted;
  }

  fail(error: unknown): void {
    this.failure = {
      error: this.failure
        ? appendSemanticCleanupError(this.failure.error, error)
        : error,
    };
  }

  closeInline(close: () => void): void {
    this.startShutdown();

    try {
      close();
    }

    catch (error) {
      this.fail(error);
    }

    finally {
      this.finishShutdown();
    }

    this.throwIfFailed();
  }

  async closeWorkers(workers: ChildProcess[]): Promise<void> {
    this.startShutdown();
    const closed = await Promise.allSettled(workers.map(closeWorker));

    this.finishShutdown();

    for (const result of closed) {
      if (result.status === "rejected") this.fail(result.reason);
    }

    this.throwIfFailed();
  }

  async closeThreads(workers: Worker[], force: boolean): Promise<void> {
    this.startShutdown();

    const closed = await Promise.allSettled(
      workers.map((worker) => closeSemanticThread(worker, force)),
    );

    this.finishShutdown();

    for (const result of closed) {
      if (result.status === "rejected") this.fail(result.reason);
    }

    this.throwIfFailed();
  }

  private throwIfFailed(): void {
    if (this.failure) throw this.failure.error;
  }
}
