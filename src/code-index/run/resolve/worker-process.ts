/** Исполнители и их нативные дети завершаются вместе, включая аварийный shutdown. */
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { workerExecArgv } from "../jobs/pool.ts";
import { runtimeEntry } from "../../../runtime-entry.ts";
import { appendSemanticCleanupError } from "../../fact-graph/semantic/errors.ts";
import { lifecycleOf } from "./worker-lifecycle.ts";
import type { SemanticRequest, SemanticResponse } from "./protocol.ts";

const SHUTDOWN_WAIT_MS = 5000;

export function startSemanticWorker(workerURL?: URL): ChildProcess {
  const entry =
    workerURL ??
    runtimeEntry(
      // @ts-ignore — настройки CommonJS, выполнение через ESM.
      import.meta.url,
      "./worker.ts",
      "./semantic-worker.mjs",
    );

  const worker = fork(
    fileURLToPath(entry),
    [],
    {
      execArgv: workerExecArgv(),
      serialization: "advanced",
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      detached: process.platform !== "win32",
    },
  );

  lifecycleOf(worker);

  return worker;
}

export async function closeWorker(worker: ChildProcess): Promise<void> {
  const lifecycle = lifecycleOf(worker);

  if (worker.exitCode !== null || worker.signalCode !== null) {
    lifecycle.stop();

    if (!lifecycle.closed) {
      await new Promise<void>((resolve) =>
        worker.once("close", () => resolve()),
      );
    }

    throw lifecycle.withCleanupErrors(
      new Error("Semantic worker exited before shutdown acknowledgement"),
    );
  }

  await new Promise<void>((resolve, reject) => {
    let acknowledged = false;
    let forced = false;
    let exited = false;
    let sendPending = false;
    let settled = false;
    let hasCloseError = false;
    let closeError: unknown;

    const failClose = (error: unknown) => {
      closeError = hasCloseError
        ? appendSemanticCleanupError(closeError, error)
        : error;

      hasCloseError = true;
      lifecycle.stop();
    };

    const finish = () => {
      if (!exited || sendPending || settled) return;

      settled = true;
      worker.off("message", onMessage);
      worker.off("error", failClose);

      if (
        hasCloseError ||
        !acknowledged ||
        forced ||
        lifecycle.errors.length > 0
      ) {
        const primary = hasCloseError
          ? closeError
          : new Error(
              "Semantic worker closed without shutdown acknowledgement",
            );

        reject(lifecycle.withCleanupErrors(primary));

        return;
      }

      resolve();
    };

    const onMessage = (message: SemanticResponse) => {
      if (message.type === "closed") acknowledged = true;

      else if (message.type === "error") failClose(new Error(message.message));
    };

    const timer = setTimeout(() => {
      forced = true;
      lifecycle.stop();
    }, SHUTDOWN_WAIT_MS);

    worker.on("message", onMessage);
    worker.on("error", failClose);

    worker.once("close", () => {
      exited = true;
      clearTimeout(timer);
      finish();
    });

    if (worker.connected) {
      sendPending = true;

      try {
        worker.send({ type: "close" } satisfies SemanticRequest, (error) => {
          sendPending = false;

          if (error) failClose(error);

          finish();
        });
      }

      catch (error) {
        sendPending = false;
        failClose(error);
        finish();
      }
    }

    else lifecycle.stop();
  });
}
