import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { wantBlame, wantVectors } from "../../../../cli/args.ts";
import { workerExecArgv } from "../../jobs/pool.ts";

export function startIndexerChild(persistent: boolean): ChildProcess {
  return fork(
    // @ts-ignore — в настройках указан CommonJS, выполнение идёт через ESM/tsx.
    fileURLToPath(new URL("../worker.ts", import.meta.url)),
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
