import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Piscina from "piscina";
import { withRunSignal } from "../jobs/cancellation.ts";
import { parseFiles } from "./parse-pool.ts";

import { observeCancellation } from "./cancellation-observer.ts";

it("cancels the complete parse batch with one listener and drains its threads", async (test) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "parse-cancellation-"),
  );

  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "2";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  const file = path.join(directory, "source.ts");
  fs.writeFileSync(file, "export const version = 1;\n");
  const controller = new AbortController();
  const reason = new Error("cancel parse batch");

  const { workers, state, submitted } = observeCancellation(
    test,
    controller.signal,
  );

  let ticks = 0;

  const running = withRunSignal(controller.signal, () =>
    parseFiles(
      Array.from({ length: 40 }, (_, index) => ({
        id: `${index}.ts`,
        absPath: file,
      })),
      () => {
        ticks += 1;
      },
    ),
  );

  const rejected = assert.rejects(
    running,
    (error: unknown) => error === reason,
  );

  await submitted;
  controller.abort(reason);
  await rejected;
  assert.equal(ticks, 0);
  assert.equal(state.destroys, 1);
  assert.equal(workers.size, 2);

  for (const worker of workers) assert.equal(worker.threadId, -1);

  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  state.observing = false;
  const fresh = new AbortController();

  const parsed = await withRunSignal(fresh.signal, () =>
    parseFiles([{ id: "source.ts", absPath: file }]),
  );

  assert.ok(parsed.get("source.ts")?.contentHash);
  assert.equal(getEventListeners(fresh.signal, "abort").length, 0);
});

it("rejects a pre-aborted parse scope before submitting any work", async (test) => {
  const controller = new AbortController();
  const reason = new Error("parse cancelled before startup");
  controller.abort(reason);
  const run = test.mock.method(Piscina.prototype, "run");

  await assert.rejects(
    withRunSignal(controller.signal, () =>
      parseFiles([{ id: "unused.ts", absPath: "/unused.ts" }]),
    ),
    (error: unknown) => error === reason,
  );

  assert.equal(run.mock.callCount(), 0);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});
