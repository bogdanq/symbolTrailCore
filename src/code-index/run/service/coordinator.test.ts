import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { BUDGET, gate, request } from "./coordinator-fixture.ts";
import { IndexCoordinator } from "./coordinator.ts";
import type { IndexRequest, IndexServiceEvent } from "./types.ts";

it("joins one active computation, replays output and drops completed jobs", async () => {
  const held = gate();
  const started = gate();
  const outputs: IndexServiceEvent[] = [];
  const joined: IndexServiceEvent[] = [];
  let executions = 0;

  const coordinator = new IndexCoordinator({
    budget: BUDGET,
    fingerprint: async () => "source-version",
    execute: async (_request, signal, emit) => {
      executions += 1;
      emit({ type: "output", stream: "stdout", text: "parse ready\n" });
      started.release();
      await held.promise;
      assert.equal(signal.aborted, false);
    },
  });

  const first = await coordinator.submit(
    request(),
    "one",
    (event) => outputs.push(event),
  );

  await started.promise;

  const second = await coordinator.submit(
    request(),
    "two",
    (event) => joined.push(event),
  );

  assert.equal(first.jobId, second.jobId);
  assert.equal(executions, 1);
  assert.equal(coordinator.stats().subscribers, 2);

  assert.ok(
    joined.some((event) => event.type === "status" && event.state === "joined"),
  );

  assert.ok(
    joined.some(
      (event) => event.type === "output" && event.text === "parse ready\n",
    ),
  );

  held.release();
  await Promise.all([first.done, second.done]);
  await setImmediate();

  assertCompletedSubscribers(
    coordinator,
    outputs,
    joined,
  );

  const repeated = await coordinator.submit(
    request(),
    "three",
    () => undefined,
  );

  await repeated.done;
  assert.notEqual(repeated.jobId, first.jobId);
  assert.equal(executions, 2);
  await coordinator.close();
});

it("accounts shared queued input buffers once and rejects a distinct snapshot beyond the budget", async (test) => {
  const { directory, source, before, bytes } = queuedInputFixture();
  const held = gate();
  let executions = 0;

  const coordinator = new IndexCoordinator({
    budget: { jobs: 1, memoryBytes: bytes },
    execute: async (_input, _signal, _emit, inputs) => {
      executions += 1;
      assert.ok(inputs);

      assert.equal(
        Buffer.from(inputs.files.readCaptured(source)!.bytes).toString(),
        before,
      );

      await held.promise;
    },
  });

  test.after(async () => {
    held.release();
    await coordinator.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const input = localRequest(directory);

  const first = await coordinator.submit(
    input,
    "first",
    () => {},
  );

  const joined = await coordinator.submit(
    input,
    "joined",
    () => {},
  );

  const queued = await coordinator.submit(
    { ...input, world: "other" },
    "queued",
    () => {},
  );

  assert.equal(first.jobId, joined.jobId);
  assert.equal(coordinator.stats().capturedInputBytes, bytes);
  assert.equal(coordinator.stats().queued, 1);
  fs.writeFileSync(source, "export const value = 2;");

  await assert.rejects(
    coordinator.submit(
      input,
      "oversized",
      () => {},
    ),
    /input snapshots exceed.*memory budget/,
  );

  assert.equal(coordinator.stats().capturedInputBytes, bytes);
  fs.writeFileSync(source, before);
  held.release();
  await Promise.all([first.done, joined.done, queued.done]);
  assert.equal(executions, 2);
  assert.equal(coordinator.stats().capturedInputBytes, 0);
});

function assertCompletedSubscribers(
  coordinator: IndexCoordinator,
  outputs: IndexServiceEvent[],
  joined: IndexServiceEvent[],
): void {
  assert.deepEqual(coordinator.stats(), {
    active: 0,
    queued: 0,
    subscribers: 0,
    budget: BUDGET,
    capturedInputBytes: 0,
  });

  assert.ok(
    outputs.some((event) => event.type === "done" && event.requestId === "one"),
  );

  assert.ok(
    joined.some((event) => event.type === "done" && event.requestId === "two"),
  );
}

function localRequest(directory: string): IndexRequest {
  return {
    cwd: directory,
    runtime: "missing-runtime.mjs",
    world: "app",
    roots: [{ name: "app", path: directory }],
    environment: {},
    options: {},
  };
}

function queuedInputFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "queued-inputs-"));
  const source = path.join(directory, "source.ts");
  const before = "export const value = 1;";
  fs.writeFileSync(source, before);
  const bytes = Buffer.byteLength(before);

  return { directory, source, before, bytes };
}
