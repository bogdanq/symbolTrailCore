import { createHash } from "node:crypto";
import type {
  SemanticContext,
  SemanticResponse,
  SemanticResult,
} from "../protocol.ts";
import type { WorkerEvents } from "../worker-channel.ts";
import { createWorkerDispatcher } from "../worker-dispatch.ts";
import { contextForWorker } from "../worker-context.ts";
import { runSignal } from "../../jobs/cancellation.ts";
import type { PoolExecution } from "./types.ts";
import type { WarmSlot } from "./warm-slot.ts";
import { WarmPoolState } from "./warm-state.ts";
import { WarmPoolCapacity } from "./warm-capacity.ts";
import { PoolDispatch } from "./dispatch.ts";

function compatibility(context: SemanticContext): string {
  return createHash("sha256")
    .update(
      JSON.stringify(
        context.snapshots.map(({ fileMap, ...snapshot }) => ({
          ...snapshot,
          files: Object.keys(fileMap).sort(),
        })),
      ),
    )
    .digest("hex");
}

export class WarmPoolExecution {
  private readonly leased: WarmSlot[] = [];
  private dispatch: PoolDispatch | undefined;
  private failure: { error: unknown } | undefined;

  constructor(
    private readonly state: WarmPoolState,
    private readonly capacity: WarmPoolCapacity,
    private readonly task: PoolExecution,
  ) {}

  private observe(slot: WarmSlot, response: SemanticResponse): void {
    this.state.observe(slot, response);

    if (this.state.estimated() > this.state.options.memoryBytes)
      this.dispatch?.fail(
        new Error("TS execution exceeded its memory reservation"),
      );
  }

  private startWorkers(events: WorkerEvents, dispatch: PoolDispatch): void {
    for (const [index, slot] of this.leased.entries()) {
      const context = contextForWorker(
        this.task.context,
        this.task.queue.jobsForWorker(index),
      );

      const dispatcher = createWorkerDispatcher(
        slot.channel(
          context,
          compatibility(context),
          (owner, response) => this.observe(owner, response),
          this.state.options.retain !== false,
        ),
        index,
        this.task.queue,
        events,
        performance.now(),
        this.task.profile,
        {
          materialize: this.task.materialize,
          flow: this.task.flow,
          preferredRoot: () => slot.root,
        },
      );

      dispatch.dispatchers.push(dispatcher);
      dispatcher.initialize(context);
    }
  }

  private async release(signal?: AbortSignal): Promise<void> {
    if (this.failure || signal?.aborted) {
      await Promise.all(
        this.leased.map((slot) => this.capacity.evict(slot, true)),
      );

      return;
    }

    const released = await Promise.allSettled(
      this.leased.map((slot) =>
        slot.release((owner, event) => this.state.observe(owner, event)),
      ),
    );

    for (const [index, slot] of this.leased.entries()) {
      const result = released[index];

      if (result?.status !== "rejected") continue;

      this.failure ??= { error: result.reason };
      await this.capacity.evict(slot, true);
    }

    if (this.state.options.retain === false)
      await Promise.all(this.leased.map((slot) => this.capacity.evict(slot)));

    else await this.capacity.trimRetainedMemory();
  }

  async run(): Promise<Map<number, SemanticResult>> {
    const signal = runSignal();
    signal?.throwIfAborted();

    const onAbort = () => this.dispatch?.fail(signal?.reason);

    signal?.addEventListener(
      "abort",
      onAbort,
      { once: true },
    );

    try {
      try {
        await this.capacity.acquire(this.task, this.leased);
        signal?.throwIfAborted();

        this.task.queue.assignWorkers(
          this.leased.length,
          this.leased.map((slot) => slot.root),
        );

        if (this.task.profile)
          this.task.profile.workerCount = this.leased.length;

        const dispatch = new PoolDispatch(this.task, this.leased.length);
        this.dispatch = dispatch;
        await dispatch.run((events) => this.startWorkers(events, dispatch));
        await this.capacity.trimIdle(false);
      }

      catch (error) {
        this.failure ??= { error };
      }

      finally {
        this.dispatch?.dispose();
        await this.release(signal);

        if (signal?.aborted)
          await Promise.all(
            this.leased.map((slot) => this.capacity.evict(slot, true)),
          );
      }

      if (this.failure) throw this.failure.error;

      signal?.throwIfAborted();

      return this.dispatch?.output ?? new Map();
    }

    finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
