import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { withRunSignal } from "../jobs/cancellation.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "semantic-cancellation-"),
  );

  const environment = new Map([
    ["FILEGRAPH_JOBS", process.env.FILEGRAPH_JOBS],
    ["FILEGRAPH_PERSISTENT_TS", process.env.FILEGRAPH_PERSISTENT_TS],
  ]);

  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_PERSISTENT_TS = "0";

  test.after(() => {
    for (const [name, value] of environment) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = ["first", "second"].map((name) => {
    const root = path.join(directory, name);
    fs.mkdirSync(root);

    fs.writeFileSync(
      path.join(root, "index.ts"),
      "export function make() { return { precise() {} }; }\nmake().precise();",
    );

    return { name, path: root };
  });

  return buildRepoIndex(roots, createJavascriptPack).snapshots;
}

it("aborts dispatched semantic jobs, terminates every thread and leaves the next pool usable", async (test) => {
  const snapshots = fixture(test);
  const controller = new AbortController();
  const reason = new Error("cancel semantic batch");

  const { workers, submitted, stopObserving } = observeSubmissions(
    test,
    controller.signal,
  );

  const running = withRunSignal(controller.signal, () =>
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, executor: "threads" },
    ),
  );

  const rejected = assert.rejects(
    running,
    (error: unknown) => error === reason,
  );

  await submitted;
  controller.abort(reason);
  await rejected;
  assert.equal(workers.size, 2);

  for (const worker of workers) assert.equal(worker.threadId, -1);

  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  stopObserving();
  const fresh = new AbortController();

  const result = await withRunSignal(fresh.signal, () =>
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, executor: "threads" },
    ),
  );

  for (const snapshot of snapshots) {
    assert.ok(
      result[snapshot.name]?.["index.ts"]?.facts.some(
        (fact) =>
          fact.role === "call" && fact.name === "precise" && fact.origin,
      ),
    );
  }

  assert.equal(getEventListeners(fresh.signal, "abort").length, 0);
});

it("rejects a pre-aborted semantic scope without creating thread channels", async (test) => {
  const snapshots = fixture(test);
  const controller = new AbortController();
  const reason = new Error("semantic cancellation before startup");
  controller.abort(reason);
  const postMessage = test.mock.method(Worker.prototype, "postMessage");

  await assert.rejects(
    withRunSignal(controller.signal, () =>
      buildFactsMapsInParallel(
        snapshots,
        undefined,
        { jobs: 2, executor: "threads" },
      ),
    ),
    (error: unknown) => error === reason,
  );

  assert.equal(postMessage.mock.callCount(), 0);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

function observeSubmissions(test: TestContext, signal: AbortSignal) {
  const workers = new Set<Worker>();
  const postMessage = Worker.prototype.postMessage;

  let started = () => {};

  const submitted = new Promise<void>((resolve) => {
    started = resolve;
  });

  let observing = true;

  test.mock.method(
    Worker.prototype,
    "postMessage",
    function (this: Worker, ...args: Parameters<Worker["postMessage"]>) {
      const message: unknown = args[0];

      if (
        observing &&
        message &&
        typeof message === "object" &&
        "type" in message
      ) {
        if (message.type === "init") {
          workers.add(this);
          assert.equal(getEventListeners(signal, "abort").length, 1);
        }

        if (message.type === "job") started();
      }

      return postMessage.apply(this, args);
    },
  );

  return {
    workers,
    submitted,
    stopObserving: () => {
      observing = false;
    },
  };
}
