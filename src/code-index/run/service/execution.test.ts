import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { openSharedFiles } from "../../ts-runtime/shared-files.ts";
import type { runIndex } from "../pipeline/index.ts";
import { acquireSharedContext } from "../resolve/source-provider.ts";
import { budget, fixture } from "./execution-fixture.ts";
import { createIndexExecution } from "./execution.ts";
import { SourceRegistry } from "./sources.ts";

it("rejects the used B snapshot when disk inputs return to the original A before authorization", async (test) => {
  const { request, source, marker, snapshot } = fixture(test);
  const before = fs.readFileSync(source, "utf8");
  const changed = 'export const version = "B";';

  const pipeline: typeof runIndex = async (_roots, _world, options) => {
    fs.writeFileSync(source, changed);

    const context = await acquireSharedContext({
      snapshots: [snapshot],
      declarations: { app: {} },
    });

    assert.ok(context.sharedFiles);

    assert.equal(
      openSharedFiles(context.sharedFiles).readFile(source),
      changed,
    );

    fs.writeFileSync(source, before);
    assert.ok(options?.beforePublish);
    await options.beforePublish();
    fs.writeFileSync(marker, "published snapshot B");
  };

  const sources = new SourceRegistry(1024 * 1024);

  await assert.rejects(
    createIndexExecution(
      sources,
      budget,
      pipeline,
    )(
      request,
      new AbortController().signal,
      () => {},
    ),
    /Captured TS sources changed before publication/,
  );

  assert.equal(fs.readFileSync(source, "utf8"), before);
  assert.equal(sources.stats.misses, 1);
  assert.equal(fs.existsSync(marker), false);
});

it("rejects process executors before inspecting invalid source inputs or calling the pipeline", async (test) => {
  const { request, marker } = fixture(test);
  request.environment.FILEGRAPH_TSC_EXECUTOR = "processes";
  request.roots[0]!.path = path.join(request.cwd, "missing-root");
  request.runtime = path.join(request.cwd, "missing-runtime.ts");
  let executions = 0;

  const pipeline: typeof runIndex = async () => {
    executions += 1;
    fs.writeFileSync(marker, "executor started");
  };

  const sources = new SourceRegistry();

  await assert.rejects(
    createIndexExecution(
      sources,
      budget,
      pipeline,
    )(
      request,
      new AbortController().signal,
      () => {},
    ),
    /requires thread executors/,
  );

  assert.equal(executions, 0);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(sources.stats.misses, 0);
});

it("does not authorize a late publication after cancellation", async (test) => {
  const { request, marker } = fixture(test);
  const controller = new AbortController();
  const failure = new Error("cancelled by test");

  const pipeline: typeof runIndex = async (_roots, _world, options) => {
    assert.ok(options?.signal);
    assert.equal(options.signal.aborted, false);
    controller.abort(failure);
    assert.equal(options.signal.aborted, true);
    assert.ok(options?.beforePublish);
    await options.beforePublish();
    fs.writeFileSync(marker, "published after cancellation");
  };

  await assert.rejects(
    createIndexExecution(
      new SourceRegistry(),
      budget,
      pipeline,
    )(
      request,
      controller.signal,
      () => {},
    ),
    (error) => error === failure,
  );

  assert.equal(fs.existsSync(marker), false);
});
