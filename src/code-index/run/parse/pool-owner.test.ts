import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Piscina from "piscina";
import { withJobBudget } from "../jobs/pool.ts";
import { withRunSignal } from "../jobs/cancellation.ts";
import { parseFiles } from "./parse-pool.ts";
import { ParsePoolOwner, withParsePool } from "./pool-owner.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";

it("reuses parse threads, bounds submissions and reads the new file version", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "owned-parse-pool-"));
  const file = path.join(directory, "index.ts");
  const owner = new ParsePoolOwner();

  test.after(async () => {
    await owner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  fs.writeFileSync(file, "export const first = 1;");
  const pools = new Set<Piscina<WorkerJob, WorkerResult>>();
  const original = Piscina.prototype.run;
  let active = 0;
  let maximum = 0;

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: Piscina<WorkerJob, WorkerResult>, job: WorkerJob) {
      pools.add(this);
      active += 1;
      maximum = Math.max(maximum, active);

      return original.call(this, job).finally(() => {
        active -= 1;
      });
    },
  );

  const run = () =>
    withParsePool(owner, () =>
      withJobBudget(2, () =>
        parseFiles(
          Array.from({ length: 20 }, (_, index) => ({
            id: `${index}.ts`,
            absPath: file,
          })),
        ),
      ),
    );

  const first = await run();
  assert.equal(pools.size, 1);
  assert.equal(maximum, 2);
  assert.ok(owner.bytes > 0);
  const [pool] = pools;
  assert.ok(pool);
  const workers = pool.threads.slice();

  const single = await withParsePool(owner, () =>
    withJobBudget(2, () => parseFiles([{ id: "single.ts", absPath: file }])),
  );

  assert.equal(single.size, 1);
  assert.equal(pools.size, 1);
  fs.writeFileSync(file, "export const second = 2;");
  const second = await run();
  assert.equal(pools.size, 1);

  const firstFile = first.get("0.ts");
  const secondFile = second.get("0.ts");
  assert.ok(firstFile);
  assert.ok(secondFile);
  assert.notEqual(firstFile.contentHash, secondFile.contentHash);
  assert.ok(secondFile.facts.some((fact) => fact.name === "second"));
  await owner.trim();
  assert.equal(owner.bytes, 0);

  for (const worker of workers) assert.equal(worker.threadId, -1);
});

it("releases a cancelled owned parse batch and admits a fresh pass", async (test) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "owned-parse-abort-"),
  );

  const file = path.join(directory, "index.ts");
  fs.writeFileSync(file, "export const current = 1;");
  const owner = new ParsePoolOwner();

  test.after(async () => {
    await owner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const controller = new AbortController();
  const reason = new Error("cancel owned parser");
  const original = Piscina.prototype.run;
  let cancelled = false;

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: Piscina<WorkerJob, WorkerResult>, job: WorkerJob) {
      const result = original.call(this, job);

      if (!cancelled) {
        cancelled = true;
        controller.abort(reason);
      }

      return result;
    },
  );

  const inputs = [{ id: "index.ts", absPath: file }];

  await assert.rejects(
    withParsePool(owner, () =>
      withRunSignal(controller.signal, () => parseFiles(inputs)),
    ),
    (error: unknown) => error === reason,
  );

  assert.equal(owner.bytes, 0);
  const fresh = await withParsePool(owner, () => parseFiles(inputs));
  assert.ok(fresh.get("index.ts")!.contentHash);
});

it("rejects overlapping parse batches before either acquisition yields", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "owned-parse-race-"));
  const file = path.join(directory, "index.ts");
  fs.writeFileSync(file, "export const current = 1;");
  const owner = new ParsePoolOwner();

  test.after(async () => {
    await owner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const run = () =>
    withParsePool(owner, () =>
      withJobBudget(1, () => parseFiles([{ id: "index.ts", absPath: file }])),
    );

  const results = await Promise.allSettled([run(), run()]);
  assert.equal(results[0]!.status, "fulfilled");
  assert.equal(results[1]!.status, "rejected");

  if (results[1]!.status === "rejected")
    assert.match(String(results[1]!.reason), /Parse pool is already in use/);

  const fresh = await run();

  assert.ok(
    fresh.get("index.ts")!.facts.some((fact) => fact.name === "current"),
  );
});

it("charges terminating parse threads until shutdown completes before the next batch", async (test) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "owned-parse-close-"),
  );

  const file = path.join(directory, "index.ts");
  fs.writeFileSync(file, "export const current = 1;");
  const owner = new ParsePoolOwner();
  let resumeClose!: () => void;

  const gate = new Promise<void>((resolve) => {
    resumeClose = resolve;
  });

  test.after(async () => {
    resumeClose();
    await owner.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const run = () =>
    withParsePool(owner, () =>
      withJobBudget(1, () => parseFiles([{ id: "index.ts", absPath: file }])),
    );

  await run();
  const retained = owner.bytes;
  assert.ok(retained > 0);
  const original = Piscina.prototype.destroy;
  let closing!: () => void;

  const started = new Promise<void>((resolve) => {
    closing = resolve;
  });

  test.mock.method(
    Piscina.prototype,
    "destroy",
    async function (this: Piscina<WorkerJob, WorkerResult>) {
      closing();
      await gate;
      await original.call(this);
    },
  );

  const trimmed = owner.trim();
  await started;
  assert.equal(owner.bytes, retained);
  let completed = false;

  const fresh = run().then((parsed) => {
    completed = true;

    return parsed;
  });

  await Promise.resolve();
  assert.equal(completed, false);
  assert.equal(owner.bytes, retained);
  resumeClose();
  await trimmed;
  const parsed = await fresh;
  assert.ok(parsed.get("index.ts")!.contentHash);
  await owner.trim();
  assert.equal(owner.bytes, 0);
});
