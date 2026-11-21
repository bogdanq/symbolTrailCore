import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { SemanticCleanupError } from "../../../fact-graph/semantic/errors.ts";
import { API, Checker, Program } from "../../../ts-runtime/sync.ts";
import { createFileResolver } from "../file-context.ts";
import { buildFactsMapsInParallel } from "../resolve.ts";
import { runWorkers } from "../worker-pool.ts";
import { assertProcessExited, fixture } from "./file-queue-fixture.ts";

it("requires shutdown acknowledgement and kills a stalled executor with its native child", async (test) => {
  if (process.platform === "win32")
    return test.skip("Process-group assertion is POSIX-specific");

  const { directory, context, jobs } = fixture(test, {
    app: { "entry.ts": "export const version = 1;" },
  });

  const pidFile = path.join(directory, "stalled-native.pid");
  const entry = path.join(directory, "stalled-worker.mjs");

  fs.writeFileSync(
    entry,
    `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
process.on('message', message => {
  if (message.type === 'init') process.send({ type: 'ready' });
  if (message.type === 'job') {
    const native = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(pidFile)}, String(native.pid));
    process.send({ type: 'done', result: { seq: message.job.seq, facts: [], libs: [], elapsedMs: 0 } });
  }
});`,
  );

  await assert.rejects(
    runWorkers(
      context,
      jobs,
      1,
      { workerURL: pathToFileURL(entry) },
    ),
    /shutdown acknowledgement/,
  );

  const pid = Number(fs.readFileSync(pidFile, "utf8"));

  await assertProcessExited(
    pid,
    "Native child survived forced executor shutdown",
  );
});

it("rejects fatal JS compiler state hidden by semantic query fallbacks", (test) => {
  const { context, jobs } = fixture(test, {
    app: { "entry.ts": "export const value = missing();" },
  });

  const failure = new Error("JS compiler state is unavailable");
  const diagnostics = Program.prototype.getConfigFileParsingDiagnostics;
  const close = test.mock.method(API.prototype, "close");
  let failed = false;

  for (const method of [
    "getSymbolAtPosition",
    "getSymbolAtLocation",
  ] as const) {
    test.mock.method(
      Checker.prototype,
      method,
      () => {
        failed = true;

        throw failure;
      },
    );
  }

  test.mock.method(
    Program.prototype,
    "getConfigFileParsingDiagnostics",
    function (this: Program) {
      if (failed) throw failure;

      return diagnostics.call(this);
    },
  );

  const resolver = createFileResolver(context, () => {});

  test.after(() => resolver.close());

  assert.throws(
    () => resolver.resolveFile(jobs[0]!),
    /TypeScript backend health check failed/,
  );

  assert.equal(failed, true);
  assert.equal(close.mock.callCount(), 1);
  resolver.close();
  assert.equal(close.mock.callCount(), 1);
});

it("retains both startup failure and native cleanup failure with the original error first", (test) => {
  const { context, jobs } = fixture(test, {
    app: { "entry.ts": "export const value = missing();" },
  });

  const primary = new Error("Primary TSC startup failure");
  const cleanup = new Error("Secondary native cleanup failure");
  const close = API.prototype.close;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    () => {
      throw primary;
    },
  );

  test.mock.method(
    API.prototype,
    "close",
    function (this: API) {
      close.call(this);

      throw cleanup;
    },
  );

  const resolver = createFileResolver(context, () => {});

  test.after(() => resolver.close());

  assert.throws(
    () => resolver.resolveFile(jobs[0]!),
    (error: unknown) => {
      assert.ok(error instanceof SemanticCleanupError);
      assert.equal(error.errors[0], primary);
      assert.equal(error.errors[1], cleanup);
      assert.equal(error.cause, primary);
      assert.match(error.message, /^Primary TSC startup failure;/);

      return true;
    },
  );
});

it("rejects undefined thrown by the final onTypes callback", async (test) => {
  const { snapshots } = fixture(test, {
    app: { "entry.ts": "export const value = missing();" },
  });

  let caught = false;

  try {
    await buildFactsMapsInParallel(
      snapshots,
      {
        onTypes: (_name, phase) => {
          if (phase === "end") throw undefined;
        },
      },
      { jobs: 1 },
    );
  }

  catch (error) {
    caught = true;
    assert.equal(error, undefined);
  }

  assert.equal(
    caught,
    true,
    "An undefined rejection became a successful catalog",
  );
});
