import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { BUDGET, gate, request } from "./coordinator-fixture.ts";
import { IndexCoordinator } from "./coordinator.ts";
import type { IndexRequest, IndexServiceEvent } from "./types.ts";

it("snapshots external source reservations once per capture while checking changing heap reservations", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "capture-budget-"));

  for (let index = 0; index < 64; index += 1)
    fs.writeFileSync(
      path.join(directory, `${index}.ts`),
      `export const v${index} = ${index};`,
    );

  let enumerations = 0;
  let checks = 0;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    captureMemory: () => {
      checks += 1;

      return {
        usedBytes: 0,
        buffers: (function* () {
          enumerations += 1;
          yield new SharedArrayBuffer(1);
        })(),
      };
    },
    execute: async () => {},
  });

  test.after(async () => {
    await coordinator.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const submission = await coordinator.submit(
    {
      cwd: directory,
      runtime: "missing-runtime.mjs",
      world: "app",
      roots: [{ name: "app", path: directory }],
      environment: {},
      options: {},
    },
    "capture",
    () => {},
  );

  await submission.done;
  assert.equal(enumerations, 1);
  assert.ok(checks >= 64);
});

it("keeps different requests in one FIFO with a shared execution cap", async () => {
  const held = gate();
  const calls: IndexRequest[] = [];
  const waiting: IndexServiceEvent[] = [];
  let active = 0;
  let maximum = 0;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "same-source-version",
    execute: async (input) => {
      active += 1;
      maximum = Math.max(maximum, active);
      calls.push(input);
      await held.promise;
      active -= 1;
    },
  });

  const original = request();
  original.environment.FILEGRAPH_JOBS = "99";

  const first = await coordinator.submit(
    original,
    "first",
    () => undefined,
  );

  await setImmediate();

  const second = await coordinator.submit(
    {
      ...original,
      environment: { ...original.environment, FILEGRAPH_TSC_SCHEDULE: "files" },
    },
    "second",
    (event) => waiting.push(event),
  );

  const third = await coordinator.submit(
    { ...original, options: { blame: true } },
    "third",
    () => undefined,
  );

  const fourth = await coordinator.submit(
    request("other"),
    "fourth",
    () => undefined,
  );

  assertQueuedRequests({
    first,
    second,
    third,
    fourth,
    coordinator,
    calls,
    waiting,
  });

  assert.equal(original.environment.FILEGRAPH_JOBS, "99");
  assert.equal(calls[0]!.environment.FILEGRAPH_JOBS, "3");
  held.release();
  await Promise.all([first.done, second.done, third.done, fourth.done]);
  assertFifoWorlds(calls, maximum);

  await coordinator.close();
});

it("does not join a changed input version while the older version runs", async () => {
  let version = "before";
  const held = gate();
  let executions = 0;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => version,
    execute: async () => {
      executions += 1;
      await held.promise;
    },
  });

  const first = await coordinator.submit(
    request(),
    "first",
    () => undefined,
  );

  version = "after";

  const second = await coordinator.submit(
    request(),
    "second",
    () => undefined,
  );

  const third = await coordinator.submit(
    request(),
    "third",
    () => undefined,
  );

  assert.notEqual(first.jobId, second.jobId);
  assert.equal(second.jobId, third.jobId);
  held.release();
  await Promise.all([first.done, second.done, third.done]);
  assert.equal(executions, 2);
  await coordinator.close();
});

function assertQueuedRequests(context: {
  first: Awaited<ReturnType<IndexCoordinator["submit"]>>;
  second: Awaited<ReturnType<IndexCoordinator["submit"]>>;
  third: Awaited<ReturnType<IndexCoordinator["submit"]>>;
  fourth: Awaited<ReturnType<IndexCoordinator["submit"]>>;
  coordinator: IndexCoordinator;
  calls: IndexRequest[];
  waiting: IndexServiceEvent[];
}): void {
  const { first, second, third, fourth, coordinator, calls, waiting } = context;

  assert.equal(
    new Set([first.jobId, second.jobId, third.jobId, fourth.jobId]).size,
    4,
  );

  assert.equal(coordinator.stats().queued, 3);
  assert.equal(calls.length, 1);

  assert.ok(
    waiting.some(
      (event) => event.type === "status" && event.reason === "resources-busy",
    ),
  );
}

function assertFifoWorlds(calls: IndexRequest[], maximum: number): void {
  assert.equal(maximum, 1);

  assert.deepEqual(
    calls.map((input) => input.world),
    ["app", "app", "app", "other"],
  );
}
