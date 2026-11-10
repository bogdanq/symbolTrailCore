import { sharedVersions } from "../tests/warm-memory-fixtures.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { withCapturedSources } from "../../input/captured-sources.ts";
import { createSharedFileBlocks } from "../../../ts-runtime/shared-files.ts";
import {
  projectReservation,
  SourceMemoryAccounting,
  WORKER_BASE_BYTES,
  PARSE_WORKER_BYTES,
} from "./warm-memory.ts";
import { createSemanticQueue } from "../job-queue.ts";
import { createPoolProgress } from "../pool-progress.ts";
import { WarmSemanticPool } from "./warm-pool.ts";

it("keeps the complete next parse reservation after trimming a retained pool", async () => {
  let retained = PARSE_WORKER_BYTES * 4;
  let trimmed = 0;
  const memory = process.memoryUsage();

  const pool = new WarmSemanticPool({
    jobs: 4,
    memoryBytes: memory.heapUsed + memory.external + PARSE_WORKER_BYTES * 2,
    retainedWorkerBytes: () => retained,
    trimOtherWorkers: async () => {
      retained = 0;
      trimmed += 1;
    },
  });

  try {
    await assert.rejects(pool.preparePass(4), /memory budget cannot admit/);
    assert.equal(trimmed, 1);
  }

  finally {
    await pool.close();
  }
});

it("counts reused blocks once and does not revisit file buffers for unchanged telemetry", () => {
  const { before, after, second } = sharedVersions();

  const account = new SourceMemoryAccounting();
  let iterations = 0;

  function* inputs() {
    iterations += 1;
    yield second;
  }

  assert.equal(
    account.total(
      [],
      [before, after],
      undefined,
      inputs(),
      1,
    ),
    45,
  );

  for (let index = 0; index < 100; index += 1)
    assert.equal(
      account.total(
        [],
        [after, before],
        undefined,
        inputs(),
        1,
      ),
      45,
    );

  assert.equal(iterations, 1);

  assert.equal(
    account.total(
      [],
      [after],
      undefined,
      inputs(),
      1,
    ),
    35,
  );

  assert.equal(iterations, 2);

  assert.equal(
    account.total(
      [],
      [after],
      undefined,
      [second, new SharedArrayBuffer(7)],
      2,
    ),
    42,
  );
});

it("refreshes source accounting for another captured input scope", () => {
  const account = new SourceMemoryAccounting();

  for (const size of [12, 25]) {
    withCapturedSources(
      () => undefined,
      () => assert.equal(account.total([], []), size),
      () => [new SharedArrayBuffer(size)],
    );
  }

  assert.equal(account.total([], []), 0);
});

it("uses the observed compiler cost when it exceeds the source-size estimate", () => {
  const jobs = [
    {
      seq: 0,
      name: "repo",
      fileId: "index.ts",
      owner: "project",
      weight: 1,
      payloadBytes: 256,
    },
  ];

  const task = {
    context: { snapshots: [], declarations: {} },
    jobs,
    queue: createSemanticQueue(
      jobs,
      1,
      "roots",
    ),
    progress: createPoolProgress(jobs, undefined),
  };

  const observed = WORKER_BASE_BYTES * 3;

  assert.ok(projectReservation(task) < observed);

  assert.equal(
    projectReservation(task, new Map([["project", observed]])),
    observed,
  );
});

it("reserves another source block when the captured version cannot be used by the provider", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-budget-"));
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "source.ts");
  const bytes = new Uint8Array(new SharedArrayBuffer(16 * 1024 * 1024));
  const descriptor = fs.openSync(file, "w");

  try {
    fs.ftruncateSync(descriptor, bytes.byteLength);
  }

  finally {
    fs.closeSync(descriptor);
  }

  const hash = createHash("sha256").update(bytes).digest("hex");
  const usage = process.memoryUsage();

  const pool = new WarmSemanticPool({
    jobs: 1,
    memoryBytes:
      usage.heapUsed + usage.external + bytes.byteLength + 8 * 1024 * 1024,
    retain: false,
  });

  test.after(() => pool.close());

  await withCapturedSources(
    (requested) =>
      requested === file
        ? { path: file, hash, bytes, mtimeNs: "0" }
        : undefined,
    async () => {
      await pool.prepareSources({ files: [file], versions: [[file, hash]] });

      await assert.rejects(
        pool.prepareSources({ files: [file], versions: [] }),
        /memory budget cannot admit/,
      );
    },
    () => [bytes.buffer as SharedArrayBuffer],
  );
});

it("includes issued pass buffers in capture admission even without a registry entry", async (test) => {
  const buffer = new SharedArrayBuffer(32);

  const snapshot = createSharedFileBlocks(
    [{ path: "/source.ts", hash: "source", bytes: buffer }],
    [],
  );

  const pool = new WarmSemanticPool({
    jobs: 1,
    memoryBytes: 1024 * 1024 * 1024,
    retain: false,
  });

  test.after(() => pool.close());
  pool.captureSources(snapshot);
  assert.ok(new Set(pool.captureMemory().buffers).has(buffer));
  await pool.finishPass();
  assert.equal(new Set(pool.captureMemory().buffers).has(buffer), false);
});
