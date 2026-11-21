import type { IndexServiceEvent } from "../types.ts";
import type { Job, Subscriber, JobResult } from "./types.ts";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class JobSubscriptions {
  subscribers = 0;

  constructor(
    private readonly empty: (job: Job) => void,
    private readonly changed: () => void,
  ) {}

  subscribe(job: Job, requestId: string, emit: Subscriber["emit"]) {
    let subscriber: Subscriber | undefined;

    const done = new Promise<void>((resolve, reject) => {
      subscriber = { requestId, emit, resolve, reject, closed: false };
      job.subscribers.add(subscriber);
      this.subscribers += 1;
    });

    if (!subscriber) throw new Error("Index subscription was not initialized");

    return { subscriber, done };
  }

  initial(
    job: Job,
    subscriber: Subscriber,
    options: { existing: boolean; active: boolean },
  ): void {
    const { existing, active } = options;
    const requestId = subscriber.requestId;

    this.deliver(
      job,
      subscriber,
      {
        type: "status",
        requestId,
        jobId: job.id,
        state: existing ? "joined" : "queued",
        ...(active && job.state === "queued"
          ? { reason: "resources-busy" }
          : {}),
      },
    );

    if (existing) {
      for (const { event } of job.history)
        this.deliver(
          job,
          subscriber,
          event,
        );
    }
  }

  deliver(job: Job, subscriber: Subscriber, event: IndexServiceEvent) {
    if (subscriber.closed) return;

    try {
      subscriber.emit(event);
    }

    catch (error) {
      this.detach(
        job,
        subscriber,
        { success: false, error },
      );
    }
  }

  cancel(job: Job, subscriber: Subscriber, error: Error): void {
    if (subscriber.closed || job.state === "settled") return;

    this.deliver(
      job,
      subscriber,
      {
        type: "error",
        requestId: subscriber.requestId,
        message: error.message,
      },
    );

    this.detach(
      job,
      subscriber,
      { success: false, error },
    );
  }

  detach(job: Job, subscriber: Subscriber, result: JobResult): void {
    if (subscriber.closed) return;

    subscriber.closed = true;
    job.subscribers.delete(subscriber);
    this.subscribers -= 1;

    if (result.success) subscriber.resolve();

    else subscriber.reject(result.error);

    if (job.subscribers.size === 0) this.empty(job);
  }

  finish(job: Job, result: JobResult): void {
    job.state = "settled";
    job.inputs = undefined;
    this.changed();

    for (const subscriber of [...job.subscribers]) {
      this.deliver(
        job,
        subscriber,
        result.success
          ? {
              type: "done",
              requestId: subscriber.requestId,
              jobId: job.id,
            }
          : {
              type: "error",
              requestId: subscriber.requestId,
              message: errorMessage(result.error),
            },
      );

      this.detach(
        job,
        subscriber,
        result,
      );
    }
  }
}
