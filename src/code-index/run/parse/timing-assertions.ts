import assert from "node:assert/strict";
import type { parseFilesInPool } from "./parse-pool.ts";
import type { WorkerResult } from "./worker-protocol.ts";

type TimingResult = {
  spans: Map<string, number>;
  progress: [number, number][];
  parsed: Awaited<ReturnType<typeof parseFilesInPool>>;
  results: Map<string, WorkerResult>;
  output: string[];
};

export function assertTiming({
  spans,
  progress,
  parsed,
  results,
  output,
}: TimingResult): void {
  assert.deepEqual(
    spans,
    new Map([
      ["app", 350],
      ["lib", 150],
    ]),
  );

  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);

  assert.deepEqual(parsed, {
    app: new Map([
      ["b.ts", results.get("app/b.ts")!.parsed],
      ["a.ts", results.get("app/a.ts")!.parsed],
    ]),
    lib: new Map([["a.ts", results.get("lib/a.ts")!.parsed]]),
  });

  assert.equal(output.length, 1);
  const profile: unknown = JSON.parse(output[0]!);
  assert.ok(profile && typeof profile === "object");
  const metrics = profile as Record<string, unknown>;
  assert.equal(metrics.workers, 2);
  assert.equal(metrics.jobs, 3);
  assert.equal(metrics.completed, 3);
  assert.equal(metrics.taskMs, 460);
  assert.equal(metrics.wallMs, 350);
}
