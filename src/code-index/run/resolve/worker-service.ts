/** Общий протокол вычислений для потока и отдельного процесса. */
import { createFileResolver } from "./file-context.ts";
import { closeAfterSemanticFailure } from "../../fact-graph/semantic/errors.ts";
import type { SemanticRequest, SemanticResponse } from "./protocol.ts";
import { threadId } from "node:worker_threads";
import { getHeapStatistics } from "node:v8";
import { unpackSemanticJob } from "../transport/semantic-job.ts";
import { unpackSemanticContext } from "../transport/semantic-context.ts";
import {
  PersistentTscSessions,
  withPersistentTscSessions,
  closePersistentTscSessions,
} from "../../fact-graph/semantic/persistent-session.ts";

class SemanticWorkerService {
  private resolver: ReturnType<typeof createFileResolver> | undefined;
  private readonly sessions = new PersistentTscSessions(1);
  private generation: number | undefined;
  private warm = false;
  private root: string | undefined;
  private retainSession = true;

  constructor(
    private readonly send: (message: SemanticResponse) => void,
    private readonly disconnect: () => void,
  ) {}

  private respond(message: SemanticResponse): void {
    if (!this.warm && process.env.FILEGRAPH_PROFILE !== "1") {
      this.send(message);

      return;
    }

    const memory = getHeapStatistics();

    this.send({
      ...message,
      generation: this.generation,
      usage: {
        threadId,
        heapBytes: memory.used_heap_size,
        heapTotalBytes: memory.total_heap_size,
        externalBytes: memory.external_memory,
        dependencyReads: this.sessions.dependencyReadCount,
        root: this.root,
        sessions: this.sessions.statistics,
        ...this.sessions.memoryStatistics,
      },
    });
  }

  private release(): void {
    this.resolver?.close();
    this.resolver = undefined;
  }

  close(): void {
    try {
      this.release();
    }

    finally {
      this.sessions.close();
      closePersistentTscSessions();
    }
  }

  private initialize(
    message: Extract<SemanticRequest, { type: "init" }>,
  ): void {
    if (this.resolver)
      throw new Error("Semantic context is already initialized");

    const profiling = process.env.FILEGRAPH_PROFILE === "1";
    const started = profiling ? performance.now() : 0;
    this.warm = message.warm === true;
    this.retainSession = message.retainSession !== false;
    this.generation = message.generation;
    const context = unpackSemanticContext(message.context, true);

    this.sessions.configure(
      context.projects
        ? "project-owners-v1"
        : (message.compatibility ?? "warm"),
      context.sharedFiles?.digest,
      true,
      this.warm && this.retainSession,
    );

    this.resolver = createFileResolver(
      context,
      (name) => this.respond({ type: "types", name }),
      (name, phase) => this.respond({ type: "context", name, phase }),
      profiling
        ? (name, milliseconds) =>
            this.respond({ type: "native-session", name, milliseconds })
        : undefined,
      this.warm
        ? (world) => this.sessions.refreshFileSystem(world.fs)
        : undefined,
    );

    this.respond({
      type: "ready",
      factPatches: true,
      packedBodies: true,
      ...(profiling ? { initMs: performance.now() - started } : {}),
    });
  }

  private execute(message: Extract<SemanticRequest, { type: "job" }>): void {
    const resolver = this.resolver;

    if (!resolver) throw new Error("Semantic worker has no context");

    const job = unpackSemanticJob(message.job);
    this.root = job.owner ?? job.name;

    const result = withPersistentTscSessions(this.sessions, () =>
      resolver.resolveFile(job),
    );

    this.respond({ type: "done", result });
  }

  receive(message: SemanticRequest): void {
    try {
      if (message.type === "close") {
        this.close();
        this.respond({ type: "closed" });
        this.disconnect();

        return;
      }

      if (message.type === "init") {
        this.initialize(message);

        return;
      }

      if (
        message.generation !== undefined &&
        message.generation !== this.generation
      )
        return;

      if (message.type === "release") {
        this.release();

        if (!this.retainSession) this.sessions.close();

        this.respond({ type: "released" });

        return;
      }

      this.execute(message);
    }

    catch (error) {
      const failure = closeAfterSemanticFailure(error, () => this.close());

      this.respond({
        type: "error",
        message:
          failure instanceof Error
            ? (failure.stack ?? failure.message)
            : String(failure),
      });

      if (message.type === "close") this.disconnect();
    }
  }
}

export function createSemanticWorkerService(
  send: (message: SemanticResponse) => void,
  disconnect: () => void,
) {
  const service = new SemanticWorkerService(send, disconnect);

  return {
    close: service.close.bind(service),
    receive: service.receive.bind(service),
  };
}
