import { parseIndexerMessage } from "./protocol.ts";
import { disconnectWorker, runIndexerBuild } from "./run.ts";

export function startOneShotWorker(): void {
  process.once("message", (message: unknown) => {
    void Promise.resolve()
      .then(() => runIndexerBuild(parseIndexerMessage(message)))
      .catch((error: unknown) => {
        console.error(error);
        process.exit(1);
      })
      .then(disconnectWorker);
  });
}
