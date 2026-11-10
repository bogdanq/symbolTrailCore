import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import childProcess, { type ForkOptions } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

export function injectShutdownFailure(test: TestContext) {
  const kill = process.kill;
  const fork = childProcess.fork;
  const closeFailure = new Error("IPC close write failed");
  let groupFailures = 0;

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  test.mock.method(
    process,
    "kill",
    (...parameters: Parameters<typeof kill>) => {
      if (parameters[0] < 0) {
        groupFailures += 1;

        throw Object.assign(new Error("kill EPERM"), { code: "EPERM" });
      }

      return Reflect.apply(
        kill,
        process,
        parameters,
      );
    },
  );

  test.mock.method(
    childProcess,
    "fork",
    (
      workerEntry: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      const worker = fork(
        workerEntry,
        args,
        options,
      );

      failWorkerClose(worker, closeFailure);

      return worker;
    },
  );

  syncBuiltinESMExports();

  return () => groupFailures;
}

function failWorkerClose(
  worker: ReturnType<typeof childProcess.fork>,
  closeFailure: Error,
) {
  const send = worker.send.bind(worker);

  worker.send = ((message: unknown, ...parameters: unknown[]) => {
    if (
      message &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "close"
    ) {
      const callback = parameters.find(
        (parameter) => typeof parameter === "function",
      );

      assert.equal(typeof callback, "function");

      process.nextTick(() => {
        if (typeof callback === "function") callback(closeFailure);
      });

      return false;
    }

    return Reflect.apply(
      send,
      worker,
      [message, ...parameters],
    );
  }) as typeof worker.send;
}
