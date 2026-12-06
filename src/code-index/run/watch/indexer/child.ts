import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { wantBlame, wantVectors } from "../../../../cli/args.ts";
import { workerExecArgv } from "../../jobs/pool.ts";
import { runtimeEntry } from "../../../../runtime-entry.ts";

export function startIndexerChild(persistent: boolean): ChildProcess {
  const entry = runtimeEntry(
    // @ts-ignore — в настройках указан CommonJS, выполнение идёт через ESM/tsx.
    import.meta.url,
    "../worker.ts",
    "./watch-worker.mjs",
  );

  return fork(
    fileURLToPath(entry),
    [
      ...(wantVectors() ? ["--vectors"] : []),
      ...(wantBlame() ? ["--blame"] : []),
    ],
    {
      execArgv: workerExecArgv(),
      ...(persistent
        ? {
            detached: process.platform !== "win32",
            env: {
              ...process.env,
              FILEGRAPH_TSC_JOBS: "1",
              FILEGRAPH_PERSISTENT_TS: "1",
            },
          }
        : {}),
    },
  );
}
