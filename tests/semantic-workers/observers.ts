import assert from "node:assert/strict";
import childProcess, {
  type ChildProcess,
  type ForkOptions,
} from "node:child_process";
import type { TestContext } from "node:test";
import { API } from "../../src/code-index/ts-runtime/sync.ts";
import type { SemanticInput } from "./fixture.ts";
import type { SemanticObservation } from "./observation.ts";

export function observeInline(
  test: TestContext,
  state: SemanticObservation,
): void {
  const updateSnapshot = API.prototype.updateSnapshot;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    function (this: API, ...parameters: Parameters<API["updateSnapshot"]>) {
      const snapshot = updateSnapshot.apply(this, parameters);
      state.inlineSessions += 1;
      state.inlinePrograms.push(this.programCount);

      return snapshot;
    },
  );
}

export function observeProcesses(
  test: TestContext,
  input: SemanticInput,
  state: SemanticObservation,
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
      const semantic = String(modulePath).endsWith("/resolve/worker.ts");

      const child = fork(
        semantic && state.failSemantic ? input.badWorker : modulePath,
        args,
        options,
      );

      state.forks += 1;

      if (semantic) {
        state.semanticForks += 1;
        state.active += 1;
        state.maximumActive = Math.max(state.maximumActive, state.active);
        observeChild(child, state);
      }

      return child;
    },
  );
}

function observeChild(child: ChildProcess, state: SemanticObservation): void {
  const send = child.send.bind(child);

  child.send = ((message: unknown, ...parameters: unknown[]) => {
    if (message && typeof message === "object" && "type" in message) {
      if (message.type === "init") state.sharedInitializations += 1;

      if (message.type === "job") {
        state.fileJobs += 1;
        assert.ok("job" in message);
        const job = message.job as Record<string, unknown>;
        assert.equal("fileId" in job, true);
        assert.equal("factsMap" in job, false);
      }
    }

    return Reflect.apply(
      send,
      child,
      [message, ...parameters],
    );
  }) as typeof child.send;

  child.on("message", (message: unknown) => {
    if (
      message &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "closed"
    ) {
      state.shutdownAcks += 1;
    }
  });

  child.once("exit", () => {
    state.active -= 1;
  });
}
