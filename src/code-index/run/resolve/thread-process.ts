/** Жизненный цикл потока: подтверждённое закрытие либо обязательная остановка. */
import { Worker } from "node:worker_threads";
import { workerExecArgv } from "../jobs/pool.ts";
import { runtimeEntry } from "../../../runtime-entry.ts";
import type { SemanticResponse } from "./protocol.ts";
import type { SemanticWorkerChannel } from "./worker-dispatch.ts";
import { packSemanticContext } from "../transport/semantic-context.ts";

const SHUTDOWN_WAIT_MS = 5000;

export function startSemanticThread(heapBytes?: number): Worker {
  const entry = runtimeEntry(
    // @ts-ignore — настройки CommonJS, выполнение через ESM.
    import.meta.url,
    "./worker-bootstrap.mjs",
    "./thread-worker.mjs",
  );

  return new Worker(entry, {
    execArgv: workerExecArgv(),
    ...(heapBytes === undefined
      ? {}
      : {
          resourceLimits: {
            maxOldGenerationSizeMb: Math.max(
              16,
              Math.floor(heapBytes / 1024 / 1024),
            ),
          },
        }),
  });
}

export function semanticThreadChannel(worker: Worker): SemanticWorkerChannel {
  return {
    pid: process.pid,
    threadId: worker.threadId,
    on: (event, listener) => worker.on(event, listener),
    once: (event, listener) => worker.once(event, listener),
    off: (event: string, listener: unknown) =>
      worker.off(event, listener as (...args: unknown[]) => void),
    send(message, callback) {
      try {
        worker.postMessage(
          message.type === "init"
            ? { ...message, context: packSemanticContext(message.context) }
            : message,
        );

        callback(null);
      }

      catch (error) {
        callback(error instanceof Error ? error : new Error(String(error)));
      }
    },
  };
}

export async function closeSemanticThread(
  worker: Worker,
  force = false,
): Promise<void> {
  if (force) {
    await worker.terminate();

    return;
  }

  if (worker.threadId === -1)
    throw new Error("Semantic thread exited before shutdown acknowledgement");

  try {
    await new Promise<void>((resolve, reject) => {
      let acknowledged = false;

      const timer = setTimeout(
        () => finish(new Error("Semantic thread did not acknowledge shutdown")),
        SHUTDOWN_WAIT_MS,
      );

      function finish(error?: Error): void {
        clearTimeout(timer);
        worker.off("message", onMessage);
        worker.off("error", finish);
        worker.off("exit", onExit);

        if (error) reject(error);

        else resolve();
      }

      function onMessage(message: SemanticResponse): void {
        if (message.type === "closed") acknowledged = true;

        else if (message.type === "error") finish(new Error(message.message));
      }

      function onExit(code: number): void {
        finish(
          acknowledged && code === 0
            ? undefined
            : new Error(
                `Semantic thread exited without acknowledgement: ${code}`,
              ),
        );
      }

      worker.on("message", onMessage);
      worker.once("error", finish);
      worker.once("exit", onExit);

      try {
        worker.postMessage({ type: "close" });
      }

      catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  finally {
    if (worker.threadId !== -1) await worker.terminate();
  }
}
