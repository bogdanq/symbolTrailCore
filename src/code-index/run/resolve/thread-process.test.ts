/** Закрытие потока подтверждается протоколом или обязательным завершением. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { it, type TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { closeSemanticThread } from "./thread-process.ts";

function evalWorker(test: TestContext, source: string): Worker {
  const worker = new Worker(source, { eval: true, execArgv: [] });

  test.after(async () => {
    if (worker.threadId !== -1) await worker.terminate();
  });

  return worker;
}

it(
  "waits for the shutdown acknowledgement and a normal thread exit",
  { timeout: 5000 },
  async (test) => {
    const worker = evalWorker(
      test,
      `const { parentPort } = require("node:worker_threads");
parentPort.on("message", (message) => {
  if (message.type !== "close") return;
  parentPort.postMessage({ type: "closed" });
  parentPort.close();
});`,
    );

    const exited = once(worker, "exit");
    await closeSemanticThread(worker);
    assert.deepEqual(await exited, [0]);
    assert.equal(worker.threadId, -1);
  },
);

it(
  "rejects a thread that exited before shutdown",
  { timeout: 5000 },
  async (test) => {
    const worker = evalWorker(test, "process.exit(0);");
    await once(worker, "exit");

    await assert.rejects(
      closeSemanticThread(worker),
      /Semantic thread exited before shutdown acknowledgement/,
    );

    assert.equal(worker.threadId, -1);
  },
);

it(
  "rejects a normal exit without the shutdown acknowledgement",
  { timeout: 5000 },
  async (test) => {
    const worker = evalWorker(
      test,
      `const { parentPort } = require("node:worker_threads");
parentPort.on("message", () => parentPort.close());`,
    );

    await assert.rejects(
      closeSemanticThread(worker),
      /Semantic thread exited without acknowledgement: 0/,
    );

    assert.equal(worker.threadId, -1);
  },
);

it(
  "forcibly terminates a busy thread without waiting for a shutdown message",
  { timeout: 5000 },
  async (test) => {
    const worker = evalWorker(
      test,
      `const { parentPort } = require("node:worker_threads");
parentPort.postMessage("busy");
for (;;) {}`,
    );

    assert.deepEqual(await once(worker, "message"), ["busy"]);
    const exited = once(worker, "exit");
    await closeSemanticThread(worker, true);
    assert.deepEqual(await exited, [1]);
    assert.equal(worker.threadId, -1);
  },
);
