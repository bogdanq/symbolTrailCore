/** Один исполнитель материализует только выданный файл и сразу передаёт ответ сборщику. */
import type { createSemanticQueue } from "./job-queue.ts";
import type { ResolveProfile } from "./profile.ts";
import {
  semanticBytes,
  SEMANTIC_PAYLOAD_OVERHEAD_BYTES,
} from "./payload-window.ts";
import { materializeTask, type SemanticTask } from "./task.ts";
import { legacySemanticJob } from "./fact-patch.ts";
import type { SemanticContext, SemanticResponse } from "./protocol.ts";
import { packSemanticJob } from "../transport/semantic-job.ts";

import type {
  SemanticWorkerChannel,
  WorkerEvents,
  DispatcherConfiguration,
  DispatcherOptions,
} from "./worker-channel.ts";

export type { SemanticWorkerChannel } from "./worker-channel.ts";

function payloadBytes(task: SemanticTask): number {
  return "payloadBytes" in task
    ? task.payloadBytes
    : semanticBytes(task) + SEMANTIC_PAYLOAD_OVERHEAD_BYTES;
}

class WorkerDispatcher {
  private readonly workerProfile: ResolveProfile["workers"][number] | undefined;
  private active: SemanticTask | undefined;
  private release: (() => void) | undefined;
  private ready = false;
  private factPatches = false;
  private packedBodies = false;
  private disposed = false;

  private readonly receive = (message: SemanticResponse) =>
    this.onMessage(message);

  private readonly error = (error: Error) => this.onError(error);
  private readonly exit = (code: number | null) => this.onExit(code);

  constructor(private readonly configuration: DispatcherConfiguration) {
    const { worker, index, profile, workerStarted } = configuration;

    this.workerProfile = profile
      ? {
          index,
          pid: worker.pid,
          ...(worker.threadId === undefined
            ? {}
            : { threadId: worker.threadId }),
          forkMs: performance.now() - workerStarted,
          initSendMs: 0,
        }
      : undefined;

    if (this.workerProfile && profile) profile.workers.push(this.workerProfile);

    worker.on("message", this.receive);
    worker.once("error", this.error);
    worker.once("exit", this.exit);
  }

  private record(): void {
    if (this.configuration.profile && this.configuration.options.flow)
      this.configuration.profile.payloadWindow =
        this.configuration.options.flow.stats();
  }

  private releasePayload(): void {
    this.release?.();
    this.release = undefined;
    this.record();
  }

  private onMessage(message: SemanticResponse): void {
    if (this.disposed || this.configuration.events.stopped()) return;

    try {
      switch (message.type) {
        case "ready": {
          if (this.ready) throw new Error("Semantic worker initialized twice");

          this.ready = true;
          this.factPatches = message.factPatches === true;
          this.packedBodies = message.packedBodies === true;

          if (this.workerProfile) {
            this.workerProfile.readyMs =
              performance.now() - this.configuration.workerStarted;

            this.workerProfile.initMs = message.initMs;
          }

          this.configuration.events.observe(
            message,
            this.configuration.worker.pid,
          );

          this.configuration.events.ready();

          return;
        }
        case "error":
          this.releasePayload();
          this.configuration.events.fail(new Error(message.message));

          return;
        case "done": {
          const { result } = message;

          if (!this.active || this.active.seq !== result.seq)
            throw new Error("Unexpected semantic worker result");

          const job = this.active;
          this.active = undefined;

          this.configuration.events.observe(
            message,
            this.configuration.worker.pid,
          );

          if (this.configuration.profile)
            this.configuration.options.flow?.observeResult(result);

          this.releasePayload();
          this.configuration.queue.complete(this.configuration.index);
          this.configuration.events.done(job, result);

          return;
        }
        default:
          this.configuration.events.observe(
            message,
            this.configuration.worker.pid,
          );
      }
    }

    catch (error) {
      this.releasePayload();
      this.configuration.events.fail(error);
    }
  }

  private onError(error: Error): void {
    if (this.disposed) return;

    this.releasePayload();
    this.configuration.events.fail(error);
  }

  private onExit(code: number | null): void {
    if (this.disposed) return;

    this.releasePayload();

    if (!this.configuration.events.completed())
      this.configuration.events.fail(
        new Error(`Semantic worker exited before completion: ${code}`),
      );
  }

  dispatch(): void {
    if (this.disposed || this.configuration.events.stopped() || this.active)
      return;

    const preferred =
      typeof this.configuration.options.preferredRoot === "function"
        ? this.configuration.options.preferredRoot()
        : this.configuration.options.preferredRoot;

    const job = this.configuration.queue.next(
      this.configuration.index,
      preferred,
      (task) =>
        this.configuration.options.flow?.canReserve(payloadBytes(task)) ?? true,
    );

    if (!job) return;

    this.active = job;

    try {
      this.release = this.configuration.options.flow?.reserve(
        payloadBytes(job),
      );

      const materialized = materializeTask(
        job,
        this.configuration.options.materialize,
      );

      const semantic = this.factPatches
        ? materialized
        : legacySemanticJob(materialized);

      const payload = this.packedBodies
        ? packSemanticJob(semantic, payloadBytes(job))
        : semantic;

      this.record();

      this.configuration.worker.send({ type: "job", job: payload }, (error) => {
        if (error && !this.disposed) this.onError(error);
      });
    }

    catch (error) {
      this.releasePayload();
      this.configuration.events.fail(error);
    }
  }

  initialize(context: SemanticContext): void {
    const sendStarted = this.configuration.profile ? performance.now() : 0;

    this.configuration.worker.send({ type: "init", context }, (error) => {
      if (this.workerProfile)
        this.workerProfile.initSendAckMs = performance.now() - sendStarted;

      if (error && !this.disposed) this.onError(error);
    });

    if (this.workerProfile)
      this.workerProfile.initSendMs = performance.now() - sendStarted;
  }

  dispose(): void {
    this.disposed = true;
    this.configuration.worker.off?.("message", this.receive);
    this.configuration.worker.off?.("error", this.error);
    this.configuration.worker.off?.("exit", this.exit);
    this.releasePayload();
    this.active = undefined;
  }
}

export function createWorkerDispatcher(
  worker: SemanticWorkerChannel,
  index: number,
  queue: ReturnType<typeof createSemanticQueue<SemanticTask>>,
  events: WorkerEvents,
  workerStarted: number,
  profile?: ResolveProfile,
  options: DispatcherOptions = {},
) {
  const dispatcher = new WorkerDispatcher({
    worker,
    index,
    queue,
    events,
    workerStarted,
    profile,
    options,
  });

  return {
    dispatch: dispatcher.dispatch.bind(dispatcher),
    initialize: dispatcher.initialize.bind(dispatcher),
    dispose: dispatcher.dispose.bind(dispatcher),
  };
}
