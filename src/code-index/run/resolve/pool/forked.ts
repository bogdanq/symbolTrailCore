import type { ChildProcess } from "node:child_process";
import type { SemanticResult } from "../protocol.ts";
import type { WorkerEvents } from "../worker-channel.ts";
import { createWorkerDispatcher } from "../worker-dispatch.ts";
import { startSemanticWorker } from "../worker-process.ts";
import { PoolLifecycle } from "./lifecycle.ts";
import { PoolDispatch } from "./dispatch.ts";
import type { PoolExecution } from "./types.ts";
import { contextForWorker } from "../worker-context.ts";

class ForkedPool {
  private readonly workers: ChildProcess[] = [];
  private readonly lifecycle: PoolLifecycle;
  private readonly dispatch: PoolDispatch;

  constructor(
    private readonly task: PoolExecution,
    private readonly workerURL: URL | undefined,
  ) {
    this.lifecycle = new PoolLifecycle(task.profile);

    this.dispatch = new PoolDispatch(
      task,
      task.queue.workerCount,
      () => this.lifecycle.startResolving(),
    );
  }

  private startWorker(index: number, events: WorkerEvents): void {
    const started = this.task.profile ? performance.now() : 0;
    const worker = startSemanticWorker(this.workerURL);
    this.workers.push(worker);

    const dispatcher = createWorkerDispatcher(
      worker,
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
    try {
      await this.dispatch.run((events) => {
        for (let index = 0; index < this.task.queue.workerCount; index += 1)
          this.startWorker(index, events);
      });
    }

    catch (error) {
      this.lifecycle.fail(error);
    }

    this.lifecycle.finishResolving();

    try {
      await this.lifecycle.closeWorkers(this.workers);
    }

    finally {
      this.dispatch.dispose();
    }

    return this.dispatch.output;
  }
}

export function runForked(
  task: PoolExecution,
  workerURL: URL | undefined,
): Promise<Map<number, SemanticResult>> {
  return new ForkedPool(task, workerURL).run();
}
