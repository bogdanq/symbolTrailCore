/** Поток имеет один текущий epoch и максимум одну удерживаемую TS-сессию. */
import type { Worker } from "node:worker_threads";
import { startSemanticThread, closeSemanticThread } from "../thread-process.ts";
import type {
  SemanticContext,
  SemanticResponse,
  SemanticUsage,
} from "../protocol.ts";
import type { SemanticWorkerChannel } from "../worker-dispatch.ts";
import { packSemanticContext } from "../../transport/semantic-context.ts";

const RELEASE_TIMEOUT_MS = 5000;

export class WarmSlot {
  readonly worker: Worker;
  busy = false;
  dead = false;
  generation = 0;
  root: string | undefined;
  context: SemanticContext | undefined;
  previousContext: SemanticContext | undefined;
  usage: SemanticUsage | undefined;
  lastUsed = performance.now();
  charge: number;
  reserved = 0;

  constructor(charge: number, heapBytes: number) {
    this.charge = charge;
    this.worker = startSemanticThread(heapBytes);

    this.worker.on("error", () => {
      this.dead = true;
    });

    this.worker.once("exit", () => {
      this.dead = true;
      this.context = undefined;
      this.previousContext = undefined;
      this.charge = 0;
    });
  }

  channel(
    context: SemanticContext,
    compatibility: string,
    observe: (slot: WarmSlot, response: SemanticResponse) => void,
    retainSession = true,
  ): SemanticWorkerChannel {
    this.worker.ref();
    this.busy = true;
    this.previousContext = this.context;
    this.context = context;
    const generation = ++this.generation;
    const removals = new Map<unknown, () => void>();

    return {
      pid: process.pid,
      threadId: this.worker.threadId,
      on: (_event, listener) => {
        const receive = (message: SemanticResponse) => {
          if (message.generation !== generation) return;

          if (message.type === "ready") this.previousContext = undefined;

          observe(this, message);
          listener(message);
        };

        this.worker.on("message", receive);
        removals.set(listener, () => this.worker.off("message", receive));
      },
      once: (
        event: "error" | "exit",
        listener: ((error: Error) => void) | ((code: number | null) => void),
      ) => {
        this.listenOnce(
          event,
          listener,
          removals,
        );
      },
      off: (_event: string, listener: unknown) => {
        removals.get(listener)?.();
        removals.delete(listener);
      },
      send: (message, callback) => {
        try {
          this.worker.postMessage(
            message.type === "init"
              ? {
                  ...message,
                  context: packSemanticContext(message.context),
                  warm: true,
                  generation,
                  compatibility,
                  retainSession,
                }
              : { ...message, generation },
          );

          callback(null);
        }

        catch (error) {
          callback(error instanceof Error ? error : new Error(String(error)));
        }
      },
    };
  }

  private listenOnce(
    event: "error" | "exit",
    listener: ((error: Error) => void) | ((code: number | null) => void),
    removals: Map<unknown, () => void>,
  ): void {
    if (event === "error") {
      const error = listener as (error: Error) => void;
      this.worker.once("error", error);
      removals.set(listener, () => this.worker.off("error", error));
    }

    else {
      const exit = listener as (code: number) => void;
      this.worker.once("exit", exit);
      removals.set(listener, () => this.worker.off("exit", exit));
    }
  }

  async release(
    observe: (slot: WarmSlot, response: SemanticResponse) => void,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => finish(new Error("TS generation release timed out")),
        RELEASE_TIMEOUT_MS,
      );

      const receive = (message: SemanticResponse) => {
        if (message.generation !== this.generation) return;

        try {
          observe(this, message);

          if (message.type === "released") finish();

          else if (message.type === "error") finish(new Error(message.message));
        }

        catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      };

      const exited = () =>
        finish(new Error("TS worker exited while releasing its generation"));

      const finish = (error?: Error) => {
        clearTimeout(timer);
        this.worker.off("message", receive);
        this.worker.off("exit", exited);

        if (error) reject(error);

        else resolve();
      };

      this.worker.on("message", receive);
      this.worker.once("exit", exited);
      this.worker.postMessage({ type: "release", generation: this.generation });
    });

    this.busy = false;
    this.reserved = 0;
    this.previousContext = undefined;
    this.lastUsed = performance.now();
    this.worker.unref();
  }

  async close(force = false): Promise<void> {
    if (this.worker.threadId !== -1)
      await closeSemanticThread(this.worker, force);

    this.dead = true;
    this.busy = false;
    this.context = undefined;
    this.previousContext = undefined;
    this.charge = 0;
    this.reserved = 0;
  }
}
