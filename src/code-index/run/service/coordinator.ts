/** Один ресурсный владелец: очередь вычислений и независимые подписки клиентов. */
import { randomUUID } from "node:crypto";
import type { IndexRequest, IndexServiceEvent } from "./types.ts";
import { validatedServiceBudget } from "./request-jobs.ts";
import { prepareRequest } from "./coordinator/requests.ts";
import type {
  CoordinatorOptions,
  IndexSubscription,
} from "./coordinator/types.ts";
import { InputCaptures } from "./coordinator/capture.ts";
import { JobSubscriptions } from "./coordinator/subscriptions.ts";
import type { Job } from "./coordinator/types.ts";
import { requestCancellation } from "./cancellation.ts";
import { retainOutput } from "./coordinator/history.ts";

export type { IndexSubscription } from "./coordinator/types.ts";

export class IndexCoordinator {
  private readonly jobs = new Map<string, Job>();
  private readonly queue = new Map<string, Job>();
  private active: Job | undefined;
  private running: Promise<void> | undefined;
  private closed = false;
  private readonly captures: InputCaptures;
  private readonly subscriptions: JobSubscriptions;

  constructor(private readonly options: CoordinatorOptions) {
    const budget = validatedServiceBudget(options.budget);
    this.options = { ...options, budget };

    this.captures = new InputCaptures({
      memoryBytes: budget.memoryBytes,
      jobs: () => this.jobs.values(),
      retainedBuffers: () => this.capturedBuffers(),
      reuse: options.reuseSource,
      captureMemory: options.captureMemory,
    });

    this.subscriptions = new JobSubscriptions(
      (job) => this.removeEmpty(job),
      () => this.captures.release(),
    );
  }

  *capturedBuffers(): Iterable<SharedArrayBuffer> {
    const jobs = new Set([
      ...this.jobs.values(),
      ...this.queue.values(),
      ...(this.active ? [this.active] : []),
    ]);

    for (const job of jobs) yield* job.inputs?.files.sharedBuffers() ?? [];

    yield* this.captures.buffers();
  }

  get capturedRevision(): number {
    return this.captures.revision;
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("Index coordinator is closed");
  }

  async submit(
    input: IndexRequest,
    requestId: string,
    emit: (event: IndexServiceEvent) => void,
  ): Promise<IndexSubscription> {
    this.assertOpen();

    const { request, key, ...prepared } = await prepareRequest(
      input,
      this.options,
      this.captures,
      () => this.assertOpen(),
    );

    if (this.closed) {
      this.captures.release(prepared.inputs);
      this.assertOpen();
    }

    const existing = this.jobs.get(key);

    const job: Job = existing ?? {
      id: randomUUID(),
      key,
      request,
      inputs: prepared.inputs,
      controller: new AbortController(),
      subscribers: new Set(),
      history: [],
      historyBytes: 0,
      state: "queued",
    };

    const { subscriber, done } = this.subscriptions.subscribe(
      job,
      requestId,
      emit,
    );

    if (!existing) {
      this.jobs.set(key, job);
      this.queue.set(job.id, job);
    }

    this.captures.release(prepared.inputs);

    this.subscriptions.initial(
      job,
      subscriber,
      { existing: Boolean(existing), active: Boolean(this.active) },
    );

    queueMicrotask(() => this.pump());

    return {
      jobId: job.id,
      done,
      cancel: () =>
        this.subscriptions.cancel(
          job,
          subscriber,
          requestCancellation(),
        ),
    };
  }

  stats() {
    let capturedInputBytes = 0;

    for (const buffer of new Set(this.capturedBuffers()))
      capturedInputBytes += buffer.byteLength;

    return {
      active: this.active ? 1 : 0,
      queued: this.queue.size,
      subscribers: this.subscriptions.subscribers,
      budget: { ...this.options.budget },
      capturedInputBytes,
    };
  }

  async close(): Promise<void> {
    this.closed = true;

    const jobs = new Set([
      ...this.queue.values(),
      ...(this.active ? [this.active] : []),
    ]);

    for (const job of jobs) {
      for (const subscriber of [...job.subscribers])
        this.subscriptions.cancel(
          job,
          subscriber,
          requestCancellation(),
        );
    }

    await this.running;
    await this.captures.close();
  }

  private forget(job: Job): void {
    if (this.jobs.get(job.key) === job) this.jobs.delete(job.key);
  }

  private removeEmpty(job: Job): void {
    this.forget(job);
    this.queue.delete(job.id);

    if (job.state === "running") job.controller.abort();

    else {
      job.inputs = undefined;
      this.captures.release();
    }
  }

  private pump(): void {
    if (this.closed || this.active) return;

    const job = this.queue.values().next().value;

    if (!job) return;

    this.queue.delete(job.id);
    this.active = job;
    job.state = "running";

    for (const subscriber of [...job.subscribers]) {
      this.subscriptions.deliver(
        job,
        subscriber,
        {
          type: "status",
          requestId: subscriber.requestId,
          jobId: job.id,
          state: "running",
        },
      );
    }

    this.running = Promise.resolve()
      .then(() => {
        if (job.controller.signal.aborted) throw requestCancellation();

        return this.options.execute(
          job.request,
          job.controller.signal,
          (event) => {
            retainOutput(job, event);

            for (const subscriber of [...job.subscribers]) {
              this.subscriptions.deliver(
                job,
                subscriber,
                event,
              );
            }
          },
          job.inputs,
        );
      })
      .then(
        () => this.finishJob(job, { success: true }),
        (error: unknown) => this.finishJob(job, { success: false, error }),
      )
      .finally(() => {
        this.active = undefined;
        this.running = undefined;
        this.pump();
      });
  }

  private finishJob(
    job: Job,
    result: Parameters<JobSubscriptions["finish"]>[1],
  ): void {
    this.forget(job);
    this.subscriptions.finish(job, result);
  }
}
