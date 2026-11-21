import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { ParsePoolOwner } from "../parse/pool-owner.ts";
import { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import { budget, fixture } from "./execution-fixture.ts";
import { createIndexExecution } from "./execution.ts";
import { ExecutionCleanupError } from "./execution-cleanup.ts";
import { SourceRegistry } from "./sources.ts";

type CleanupStep = "finish" | "warm-close" | "parse-close";
type CleanupFailures = Partial<Record<CleanupStep, { error: unknown }>>;

function observeCleanup(test: TestContext, failures: CleanupFailures) {
  const steps: string[] = [];

  const cleanup = (step: CleanupStep) => async () => {
    steps.push(step);
    const failure = failures[step];

    if (failure) throw failure.error;
  };

  test.mock.method(
    WarmSemanticPool.prototype,
    "finishPass",
    cleanup("finish"),
  );

  test.mock.method(
    WarmSemanticPool.prototype,
    "close",
    cleanup("warm-close"),
  );

  test.mock.method(
    ParsePoolOwner.prototype,
    "close",
    cleanup("parse-close"),
  );

  return steps;
}

for (const step of ["finish", "warm-close", "parse-close"] as const) {
  it(`attempts all owned execution cleanup after ${step} fails`, async (test) => {
    const { request } = fixture(test);
    const failure = new Error(`${step} failed`);
    const steps = observeCleanup(test, { [step]: { error: failure } });

    const execute = createIndexExecution(
      new SourceRegistry(),
      budget,
      async () => {
        steps.push("pipeline");
      },
    );

    await assert.rejects(
      execute(
        request,
        new AbortController().signal,
        () => {},
      ),
      (error) => error === failure,
    );

    assert.deepEqual(steps, [
      "pipeline",
      "finish",
      "warm-close",
      "parse-close",
    ]);
  });
}

it("retains the pipeline rejection and every execution cleanup failure in order", async (test) => {
  const { request } = fixture(test);
  const primary = new Error("pipeline failed");
  const finish = new Error("finish failed");
  const warm = new Error("warm close failed");
  const parse = new Error("parse close failed");

  const steps = observeCleanup(test, {
    finish: { error: finish },
    "warm-close": { error: warm },
    "parse-close": { error: parse },
  });

  const execute = createIndexExecution(
    new SourceRegistry(),
    budget,
    async () => {
      steps.push("pipeline");

      throw primary;
    },
  );

  await assert.rejects(
    execute(
      request,
      new AbortController().signal,
      () => {},
    ),
    (error: unknown) => {
      assert.ok(error instanceof ExecutionCleanupError);
      assert.deepEqual(error.errors, [primary, finish, warm, parse]);
      assert.ok("cause" in error);
      assert.equal(error.cause, primary);

      return true;
    },
  );

  assert.deepEqual(steps, ["pipeline", "finish", "warm-close", "parse-close"]);
});

for (const primary of [new Error("pipeline failed"), undefined]) {
  it(`preserves an isolated ${primary === undefined ? "undefined" : "Error"} pipeline rejection`, async (test) => {
    const { request } = fixture(test);
    const steps = observeCleanup(test, {});

    const execute = createIndexExecution(
      new SourceRegistry(),
      budget,
      async () => {
        throw primary;
      },
    );

    await assert.rejects(
      execute(
        request,
        new AbortController().signal,
        () => {},
      ),
      (error) => error === primary,
    );

    assert.deepEqual(steps, ["finish", "warm-close", "parse-close"]);
  });
}

for (const external of ["warm", "parse", "both"]) {
  it(`keeps external ${external} owners open when finishing an execution fails`, async (test) => {
    const { request } = fixture(test);
    const failure = new Error("finish failed");
    const steps = observeCleanup(test, { finish: { error: failure } });
    const hasWarm = external !== "parse";
    const hasParse = external !== "warm";

    const execute = createIndexExecution(
      new SourceRegistry(),
      budget,
      async () => {},
      hasWarm ? new WarmSemanticPool(budget) : undefined,
      hasParse ? new ParsePoolOwner() : undefined,
    );

    await assert.rejects(
      execute(
        request,
        new AbortController().signal,
        () => {},
      ),
      (error) => error === failure,
    );

    assert.deepEqual(steps, [
      "finish",
      ...(!hasWarm ? ["warm-close"] : []),
      ...(!hasParse ? ["parse-close"] : []),
    ]);
  });
}
