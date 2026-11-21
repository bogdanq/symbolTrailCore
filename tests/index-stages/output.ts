import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { StageObservation } from "./observers.ts";

export function observeOutput(
  test: TestContext,
  state: StageObservation,
): void {
  test.mock.method(
    console,
    "log",
    (...values: unknown[]) => {
      if (values[0] !== "profile pipeline" || typeof values[1] !== "string")
        return;

      const profile: unknown = JSON.parse(values[1]);
      assert.ok(profile && typeof profile === "object");
      state.pipelineProfile = profile as Record<string, unknown>;
    },
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );
}
