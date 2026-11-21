import {
  closePersistentTscSessions,
  preparePersistentTscRun,
} from "../../../fact-graph/semantic/persistent-session.ts";
import { isRecord, parseIndexerMessage } from "./protocol.ts";
import { disconnectWorker, runIndexerBuild } from "./run.ts";

function reportFailure(error: unknown, requestId: unknown): void {
  try {
    closePersistentTscSessions();
  }

  catch (cleanup) {
    console.error("Persistent TS cleanup failed", cleanup);
  }

  process.send?.({
    type: "error",
    requestId,
    error: error instanceof Error ? error.message : String(error),
  });
}

export function startPersistentWorker(): void {
  process.once("exit", () => {
    try {
      closePersistentTscSessions();
    }

    catch (error) {
      console.error(error);
    }
  });

  let running = Promise.resolve();
  let closing = false;
  let closed = false;

  function finish(): void {
    if (closed) return;

    closed = true;
    closePersistentTscSessions();
    disconnectWorker();
  }

  process.on("message", (message: unknown) => {
    if (isRecord(message) && message.type === "close") {
      closing = true;
      void running.then(finish);

      return;
    }

    const requestId = isRecord(message) ? message.requestId : undefined;

    running = running
      .then(async () => {
        const request = parseIndexerMessage(message);
        preparePersistentTscRun(request.changedPaths, request.rebuild);
        await runIndexerBuild(request);
        process.send?.({ type: "done", requestId });
      })
      .catch((error: unknown) => reportFailure(error, requestId))
      .then(() => {
        if (closing) finish();
      });
  });
}
