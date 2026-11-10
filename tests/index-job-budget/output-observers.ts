import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Observation } from "./types.ts";

export function observeProfiles(test: TestContext, state: Observation): void {
  test.mock.method(
    console,
    "log",
    (line: unknown) => {
      if (typeof line !== "string" || !line.startsWith("profile ts ")) return;

      const profile: unknown = JSON.parse(line.slice("profile ts ".length));

      assert.ok(profile && typeof profile === "object");

      assert.ok(
        "workerCount" in profile && typeof profile.workerCount === "number",
      );

      assert.ok("jobCount" in profile && typeof profile.jobCount === "number");

      assert.ok(
        "nativeSessionCount" in profile &&
          typeof profile.nativeSessionCount === "number",
      );

      state.profiles.push({
        workerCount: profile.workerCount,
        jobCount: profile.jobCount,
        sessions: profile.nativeSessionCount,
      });
    },
  );
}

export function observeProgress(test: TestContext, state: Observation): void {
  test.mock.method(
    process.stderr,
    "write",
    (chunk: string) => {
      state.progress.push(chunk);

      return true;
    },
  );
}
