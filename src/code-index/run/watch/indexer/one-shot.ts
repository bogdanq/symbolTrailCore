import type { ChildProcess } from "node:child_process";
import type { IndexRun } from "../../../../cli/args.ts";
import { startIndexerChild } from "./child.ts";

export function createOneShotIndexer() {
  let child: ChildProcess | undefined;

  function run(
    selected: IndexRun,
    rebuild: boolean,
    changedPaths: string[],
    isStopping: () => boolean,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      child = startIndexerChild(false);
      child.once("error", reject);

      child.once("exit", (code, signal) => {
        child = undefined;

        if (isStopping() || code === 0) resolve();

        else reject(new Error(`indexer exited: ${signal ?? code}`));
      });

      child.send({ run: selected, rebuild, changedPaths });
    });
  }

  function stop(timeoutMs: number): () => void {
    const active = child;

    const force = setTimeout(() => active?.kill("SIGKILL"), timeoutMs);

    force.unref();
    active?.kill("SIGTERM");

    return () => clearTimeout(force);
  }

  return { run, stop };
}
