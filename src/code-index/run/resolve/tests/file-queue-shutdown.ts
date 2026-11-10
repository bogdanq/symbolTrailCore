import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { SemanticCleanupError } from "../../../fact-graph/semantic/errors.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { runWorkers } from "../worker-pool.ts";
import { closeWorker, startSemanticWorker } from "../worker-process.ts";
import { assertProcessExited, fixture } from "./file-queue-fixture.ts";
import { injectShutdownFailure } from "./file-queue-shutdown-fixture.ts";

it("reports a shutdown error response instead of replacing it with an acknowledgement timeout", async (test) => {
  const { directory, context, jobs } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const entry = path.join(directory, "cleanup-error-worker.mjs");

  fs.writeFileSync(
    entry,
    `process.on('message', message => {
  if (message.type === 'init') process.send({ type: 'ready' });
  if (message.type === 'job') process.send({ type: 'done', result: { seq: message.job.seq, facts: [], libs: [], elapsedMs: 0 } });
  if (message.type === 'close') process.send({ type: 'error', message: 'Native cleanup exploded' });
});`,
  );

  await assert.rejects(
    runWorkers(
      context,
      jobs,
      1,
      { workerURL: pathToFileURL(entry) },
    ),
    /Native cleanup exploded/,
  );
});

it("rejects an executor that exits with code zero before shutdown and kills its native child", async (test) => {
  if (process.platform === "win32")
    return test.skip("Process-group assertion is POSIX-specific");

  const { directory, jobs } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const entry = path.join(directory, "early-exit-worker.mjs");
  const pidFile = path.join(directory, "early-exit-native.pid");

  fs.writeFileSync(
    entry,
    `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
process.on('message', message => {
  if (message.type === 'job') {
    const native = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(pidFile)}, String(native.pid));
    process.send({ type: 'done', result: { seq: message.job.seq, facts: [], libs: [], elapsedMs: 0 } }, () => process.exit(0));
  }
});`,
  );

  const worker = startSemanticWorker(pathToFileURL(entry));

  const exited = new Promise<void>((resolve) =>
    worker.once("close", () => resolve()),
  );

  worker.send({ type: "job", job: jobs[0]! });
  await exited;
  assert.equal(worker.exitCode, 0);
  const pid = Number(fs.readFileSync(pidFile, "utf8"));

  test.after(() => {
    try {
      process.kill(pid, "SIGKILL");
    }

    catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "ESRCH"
      )
        throw error;
    }
  });

  await assert.rejects(
    closeWorker(worker),
    /exited before shutdown acknowledgement/,
  );

  await assertProcessExited(
    pid,
    "Native child survived an unacknowledged executor exit",
  );
});

it("preserves the task error and reports EPERM from asynchronous shutdown without an uncaught exception", async (test) => {
  if (process.platform === "win32")
    return test.skip("Process-group failure injection is POSIX-specific");

  const { directory, snapshots } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const entry = path.join(directory, "failed-task-worker.mjs");

  fs.writeFileSync(
    entry,
    `process.on('message', message => {
  if (message.type === 'init') process.send({ type: 'ready' });
  if (message.type === 'job') process.send({ type: 'error', message: 'Primary task failed' });
});`,
  );

  const groupFailures = injectShutdownFailure(test);

  await assert.rejects(
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 1, workerURL: pathToFileURL(entry) },
    ),
    (error: unknown) => {
      assert.ok(error instanceof SemanticCleanupError);
      assert.ok(error.errors[0] instanceof Error);
      assert.equal(error.errors[0].message, "Primary task failed");
      assert.match(error.message, /^Primary task failed;/);
      assert.match(error.message, /IPC close write failed/);
      assert.match(error.message, /kill EPERM/);

      return true;
    },
  );

  assert.ok(groupFailures() > 0);
});
