/** Барьер готовности, приём результатов и повторная выдача одинаковы для всех транспортов. */
import type { SemanticResult } from "../protocol.ts";
import type { WorkerEvents } from "../worker-channel.ts";
import type { createWorkerDispatcher } from "../worker-dispatch.ts";
import type { PoolExecution } from "./types.ts";

export class PoolDispatch {
  readonly dispatchers: ReturnType<typeof createWorkerDispatcher>[] = [];
  readonly output = new Map<number, SemanticResult>();
  private readyCount = 0;
  private completedCount = 0;
  private reject: ((error: unknown) => void) | undefined;
  private failure: { error: unknown } | undefined;

  constructor(
    private readonly task: PoolExecution,
    private readonly workerCount: number,
    private readonly onReady?: () => void,
  ) {}

  get failed(): boolean {
    return this.failure !== undefined;
  }

  dispatch(): void {
    for (const dispatcher of this.dispatchers) dispatcher.dispatch();
  }

  fail(error: unknown): void {
    if (this.failure) return;

    this.failure = { error };
    this.reject?.(error);
  }

  private events(resolve: () => void): WorkerEvents {
    return {
      stopped: () => this.failed,
      completed: () => this.completedCount === this.task.jobs.length,
      ready: () => {
        this.readyCount += 1;

        if (this.readyCount !== this.workerCount) return;

        this.onReady?.();
        this.dispatch();
      },
      done: (job, result) => {
        if (this.task.accept) this.task.accept(job, result);

        else this.output.set(result.seq, result);

        this.completedCount += 1;
        this.task.progress.complete(job, result);

        if (this.completedCount === this.task.jobs.length) resolve();

        else this.dispatch();
      },
      observe: this.task.progress.observe,
      fail: (error) => this.fail(error),
    };
  }

  async run(start: (events: WorkerEvents) => void): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.reject = reject;

      if (this.failure) {
        reject(this.failure.error);

        return;
      }

      try {
        start(this.events(resolve));
      }

      catch (error) {
        this.fail(error);
      }
    });
  }

  dispose(): void {
    for (const dispatcher of this.dispatchers) dispatcher.dispose();
  }
}
