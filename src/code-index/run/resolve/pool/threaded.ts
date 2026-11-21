/** Семантические потоки используют одну физическую область исходных байтов. */
import type { Worker } from "node:worker_threads";
import { runSignal } from "../../jobs/cancellation.ts";
import type { SemanticResult } from "../protocol.ts";
import type { WorkerEvents } from "../worker-channel.ts";
import { createWorkerDispatcher } from "../worker-dispatch.ts";
import {
  startSemanticThread,
  semanticThreadChannel,
} from "../thread-process.ts";
import { PoolLifecycle } from "./lifecycle.ts";
import { PoolDispatch } from "./dispatch.ts";
import type { PoolExecution } from "./types.ts";
import { warmSemanticPool } from "./warm-scope.ts";
import { contextForWorker } from "../worker-context.ts";

class ThreadedPool {
  private readonly workers: Worker[] = [];
  private readonly lifecycle: PoolLifecycle;
  private readonly dispatch: PoolDispatch;

  constructor(private readonly task: PoolExecution) {
    this.lifecycle = new PoolLifecycle(task.profile);

    this.dispatch = new PoolDispatch(
      task,
      task.queue.workerCount,
      () => this.lifecycle.startResolving(),
    );
  }

  private startWorker(index: number, events: WorkerEvents): void {
    const started = this.task.profile ? performance.now() : 0;
    const worker = startSemanticThread();
    this.workers.push(worker);

    const dispatcher = createWorkerDispatcher(
      semanticThreadChannel(worker),
      index,
      this.task.queue,
      events,
      started,
      this.task.profile,
      { materialize: this.task.materialize, flow: this.task.flow },
    );

    this.dispatch.dispatchers.push(dispatcher);

    dispatcher.initialize(
      contextForWorker(this.task.context, this.task.queue.jobsForWorker(index)),
    );
  }

  async run(): Promise<Map<number, SemanticResult>> {
    const signal = runSignal();
    signal?.throwIfAborted();

    const onAbort = () => this.dispatch.fail(signal?.reason);

    signal?.addEventListener(
      "abort",
      onAbort,
      { once: true },
    );

    try {
      try {
        await this.dispatch.run((events) => {
          if (signal?.aborted) {
            onAbort();

            return;
          }

          for (let index = 0; index < this.task.queue.workerCount; index += 1)
            this.startWorker(index, events);
        });
      }

      catch (error) {
        this.lifecycle.fail(error);
      }

      this.lifecycle.finishResolving();
      await this.lifecycle.closeThreads(this.workers, this.dispatch.failed);
      signal?.throwIfAborted();

      return this.dispatch.output;
    }

    finally {
      this.dispatch.dispose();
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

export async function runThreaded(
  task: PoolExecution,
): Promise<Map<number, SemanticResult>> {
  const owner = warmSemanticPool();

  return owner ? owner.run(task) : new ThreadedPool(task).run();
}
