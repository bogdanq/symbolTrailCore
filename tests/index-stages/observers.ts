import assert from "node:assert/strict";
import childProcess, { type ForkOptions } from "node:child_process";
import type { TestContext } from "node:test";
import workerThreads, { type WorkerOptions } from "node:worker_threads";
import Piscina from "piscina";
import type { StageInput } from "./fixture.ts";

export type StageObservation = {
  parsed: number;
  parseFinishedAt: number;
  resolvers: number;
  pipelineProfile: Record<string, unknown>;
};

export function observeParse(test: TestContext, state: StageObservation): void {
  const run = Piscina.prototype.run;

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: Piscina, ...args: Parameters<Piscina["run"]>) {
      return run.apply(this, args).then((result) => {
        state.parsed += 1;
        state.parseFinishedAt = Date.now();

        return result;
      });
    },
  );
}

export function observeResolvers(
  test: TestContext,
  input: StageInput,
  state: StageObservation,
): void {
  const fork = childProcess.fork;
  const Thread = workerThreads.Worker;

  test.mock.method(
    childProcess,
    "fork",
    (
      modulePath: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      assert.match(String(modulePath), /run\/resolve\/worker\.ts$/);

      assertBarriers(input, state);

      return fork(
        modulePath,
        args,
        options,
      );
    },
  );

  test.mock.method(
    workerThreads,
    "Worker",
    function (entry: string | URL, options: WorkerOptions = {}) {
      if (String(entry).endsWith("/resolve/worker-bootstrap.mjs"))
        assertBarriers(input, state);

      return new Thread(entry, options);
    },
  );
}

export function assertBarriers(
  input: StageInput,
  state: StageObservation,
): void {
  assert.equal(
    state.parsed,
    2,
    "all repositories must finish parsing first",
  );

  const trace = input.readTrace();

  const blame = trace.filter(
    (row) => row.event === "start" && row.argv?.includes("blame"),
  );

  const finished = new Set(
    trace.filter((row) => row.event === "exit").map((row) => row.sid),
  );

  assert.equal(blame.length, 2);

  assert.ok(
    blame.every((row) => finished.has(row.sid)),
    "all Git blame processes must exit before resolve",
  );

  assert.ok(
    blame.every((row) => Date.parse(row.time) >= state.parseFinishedAt),
    "blame must start after the global parse barrier",
  );

  state.resolvers += 1;
}
