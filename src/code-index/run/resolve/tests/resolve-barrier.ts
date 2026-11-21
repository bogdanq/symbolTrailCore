import childProcess, { type ForkOptions } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { type TestContext } from "node:test";
import { PARALLEL } from "./resolve-fixture.ts";

export function initialWorkerBarrier(test: TestContext): string[][] {
  const fork = childProcess.fork;
  const pending: (() => void)[] = [];
  const histories: string[][] = [];

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  test.mock.method(
    childProcess,
    "fork",
    (
      modulePath: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      const child = fork(
        modulePath,
        args,
        options,
      );

      if (!String(modulePath).endsWith("/resolve/worker.ts")) return child;

      observeInitialWorker(
        test,
        child,
        pending,
        histories,
      );

      return child;
    },
  );

  syncBuiltinESMExports();

  return histories;
}

function observeInitialWorker(
  test: TestContext,
  child: ReturnType<typeof childProcess.fork>,
  pending: (() => void)[],
  histories: string[][],
) {
  const history: string[] = [];
  histories.push(history);
  const on = child.on.bind(child);

  test.mock.method(
    child,
    "on",
    (event: string, listener: (...parameters: unknown[]) => void) => {
      if (event !== "message") return on(event, listener);

      return on("message", (...parameters: unknown[]) => {
        const message = parameters[0];

        if (message && typeof message === "object" && "type" in message) {
          if (message.type === "ready") {
            pending.push(() => listener(...parameters));

            if (pending.length === PARALLEL.jobs) {
              for (const ready of pending) ready();
            }

            return;
          }

          if (
            message.type === "context" &&
            "phase" in message &&
            message.phase === "open" &&
            "name" in message &&
            typeof message.name === "string"
          ) {
            history.push(message.name);
          }
        }

        listener(...parameters);
      });
    },
  );
}
