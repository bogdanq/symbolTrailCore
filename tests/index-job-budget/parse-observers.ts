import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import Piscina from "piscina";
import { API } from "../../src/code-index/ts-runtime/sync.ts";
import type { WorkerJob } from "../../src/code-index/run/parse/worker-protocol.ts";
import type { BudgetInput, Observation, ParsePool } from "./types.ts";

export function observeInline(
  test: TestContext,
  input: BudgetInput,
  state: Observation,
): void {
  const updateSnapshot = API.prototype.updateSnapshot;

  test.mock.method(
    API.prototype,
    "updateSnapshot",
    function (this: API, ...args: Parameters<API["updateSnapshot"]>) {
      assert.equal(state.parseExecutors, 0);
      assert.equal(state.parsed.length, input.expectedFiles);
      const snapshot = updateSnapshot.apply(this, args);
      assert.ok(snapshot.getProjects().length > 0);
      const first = args[0]?.openFiles?.[0];

      const root = input.roots.find((candidate) =>
        first?.startsWith(`${candidate.path}/`),
      );

      assert.ok(root);
      state.opened.set(root.name, (state.opened.get(root.name) ?? 0) + 1);

      return snapshot;
    },
  );
}

export function observeParse(test: TestContext, state: Observation): void {
  const run: ParsePool["run"] = Piscina.prototype.run;
  const destroy = Piscina.prototype.destroy;

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: ParsePool, task: WorkerJob) {
      assert.equal(
        state.semanticExecutors,
        0,
        "parse must finish before semantic workers start",
      );

      if (!state.pools.has(this)) {
        state.pools.add(this);
        state.parseExecutors += this.options.maxThreads;

        state.maximumExecutors = Math.max(
          state.maximumExecutors,
          state.parseExecutors,
        );
      }

      state.parsed.push(task);

      return run.call(this, task);
    },
  );

  test.mock.method(
    Piscina.prototype,
    "destroy",
    async function (this: ParsePool) {
      await destroy.call(this);
      state.parseExecutors -= this.options.maxThreads;
    },
  );
}
