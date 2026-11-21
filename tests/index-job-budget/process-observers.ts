import assert from "node:assert/strict";
import childProcess, {
  type ChildProcess,
  type ForkOptions,
} from "node:child_process";
import type { TestContext } from "node:test";
import type { BudgetInput, Observation } from "./types.ts";

export function observeProcesses(
  test: TestContext,
  input: BudgetInput,
  state: Observation,
): void {
  const fork = childProcess.fork;

  test.mock.method(
    childProcess,
    "fork",
    (
      modulePath: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      assert.ok(
        String(modulePath).endsWith("/resolve/worker.ts"),
        "the pipeline must not fork repository snapshots",
      );

      assert.equal(state.parseExecutors, 0);
      assert.equal(state.parsed.length, input.expectedFiles);

      const child = fork(
        modulePath,
        args,
        options,
      );

      const jobs: { name: string; fileId: string }[] = [];
      state.assigned.set(child.pid!, jobs);
      state.forks += 1;
      state.semanticExecutors += 1;

      state.maximumExecutors = Math.max(
        state.maximumExecutors,
        state.semanticExecutors,
      );

      observeChild(
        test,
        child,
        jobs,
        state,
      );

      return child;
    },
  );
}

function observeChild(
  test: TestContext,
  child: ChildProcess,
  jobs: { name: string; fileId: string }[],
  state: Observation,
): void {
  const send = child.send;

  test.mock.method(
    child,
    "send",
    function (message: unknown, ...parameters: unknown[]) {
      if (
        message &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "job" &&
        "job" in message
      ) {
        const job = message.job;

        if (
          job &&
          typeof job === "object" &&
          "name" in job &&
          typeof job.name === "string" &&
          "fileId" in job &&
          typeof job.fileId === "string"
        ) {
          jobs.push({ name: job.name, fileId: job.fileId });
        }
      }

      return Reflect.apply(
        send,
        child,
        [message, ...parameters],
      ) as boolean;
    },
  );

  child.once("close", () => {
    state.semanticExecutors -= 1;
  });

  child.on("message", (message: unknown) => {
    if (
      message &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "native-session" &&
      "name" in message &&
      typeof message.name === "string"
    ) {
      state.opened.set(message.name, (state.opened.get(message.name) ?? 0) + 1);
    }
  });
}
