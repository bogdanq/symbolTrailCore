import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import childProcess, { type ForkOptions } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { API } from "../../../ts-runtime/sync.ts";

type WorkerHistory = {
  jobs: number;
  init: number;
  opened: number;
  closed: number;
};

export function observeWorkers(test: TestContext) {
  const fork = childProcess.fork;

  const histories: WorkerHistory[] = [];

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  test.mock.method(
    childProcess,
    "fork",
    (
      entry: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      const worker = fork(
        entry,
        args,
        options,
      );

      if (!String(entry).endsWith("/resolve/worker.ts")) return worker;

      observeWorker(worker, histories);

      return worker;
    },
  );

  syncBuiltinESMExports();

  return histories;
}

function observeWorker(
  worker: ReturnType<typeof childProcess.fork>,
  histories: WorkerHistory[],
) {
  const history = { jobs: 0, init: 0, opened: 0, closed: 0 };
  histories.push(history);
  const send = worker.send.bind(worker);

  worker.send = ((message: unknown, ...parameters: unknown[]) => {
    if (message && typeof message === "object" && "type" in message) {
      if (message.type === "init") history.init += 1;

      if (message.type === "job") {
        history.jobs += 1;
        assert.ok("job" in message);
        const job = message.job as Record<string, unknown>;
        assert.equal("factsMap" in job, false);
        assert.equal("fileId" in job, true);
      }
    }

    return Reflect.apply(
      send,
      worker,
      [message, ...parameters],
    );
  }) as typeof worker.send;

  worker.on("message", (message: unknown) => {
    assert.ok(message && typeof message === "object" && "type" in message);

    if (message.type === "context" && "phase" in message) {
      if (message.phase === "open") history.opened += 1;

      else history.closed += 1;
    }

    if (message.type === "done" && "result" in message) {
      const result = message.result as Record<string, unknown>;
      assert.equal("factsMap" in result, false);
      assert.equal("facts" in result, false);
      assert.equal("patch" in result, true);
    }
  });
}

export function observeSessions(test: TestContext) {
  const update = API.prototype.updateSnapshot;
  const close = API.prototype.close;
  let opens = 0;
  let closes = 0;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    function (this: API, ...args: Parameters<API["updateSnapshot"]>) {
      opens += 1;

      return update.apply(this, args);
    },
  );

  test.mock.method(
    API.prototype,
    "close",
    function (this: API) {
      closes += 1;

      return close.call(this);
    },
  );

  return {
    get opens() {
      return opens;
    },
    get closes() {
      return closes;
    },
  };
}
