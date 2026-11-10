/** Сервис загружает TS-исполнителя независимо от рабочего каталога первого клиента. */
import assert from "node:assert/strict";
import path from "node:path";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { it } from "node:test";
import { workerExecArgv } from "./pool.ts";

it("starts a real worker with an absolute loader from an unrelated cwd", async (test) => {
  const previousDirectory = process.cwd();
  const previousArguments = process.execArgv;

  test.after(() => {
    process.chdir(previousDirectory);
    process.execArgv = previousArguments;
  });

  process.execArgv = [];
  const args = workerExecArgv();
  assert.equal(args[0], "--import");
  assert.match(args[1]!, /^file:\/\//);
  process.chdir(path.parse(previousDirectory).root);

  const worker = new Worker(
    'require("node:worker_threads").parentPort.postMessage("ready")',
    { eval: true, execArgv: args },
  );

  test.after(async () => {
    await worker.terminate();
  });

  assert.deepEqual(await once(worker, "message"), ["ready"]);
});
