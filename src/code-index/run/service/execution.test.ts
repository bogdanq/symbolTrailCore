import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { runIndex } from "../pipeline/index.ts";
import { budget, fixture } from "./execution-fixture.ts";
import { createIndexExecution } from "./execution.ts";
import { SourceRegistry } from "./sources.ts";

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

  const pipeline: typeof runIndex = async (roots, world, options) => {
    await runIndex(
      roots,
      world,
      {
        ...options,
        beforePublish: async () => controller.abort(failure),
      },
    );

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
