import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";

export async function emptyStage(test: TestContext) {
  const previous = process.env.FILEGRAPH_PROFILE;
  process.env.FILEGRAPH_PROFILE = "1";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previous;
  });

  const lines: string[] = [];

  test.mock.method(
    console,
    "log",
    (line: string) => lines.push(line),
  );

  assert.deepEqual(await buildFactsMapsInParallel([]), {});
  assert.equal(lines.length, 1);

  const profile = JSON.parse(
    lines[0]!.slice("profile ts ".length),
  ) as ResolveProfile;

  assert.equal(profile.jobCount, 0);
  assert.equal(profile.workerCount, 0);
  assert.equal(profile.nativeSessionCount, 0);
  assert.equal(profile.resolveWallMs, 0);
  assert.equal(profile.projectPlanningMs, 0);
  assert.equal(profile.sharedSourcesMs, 0);
  assert.equal(profile.workerAcquireMs, 0);
  assert.deepEqual(profile.workers, []);
}
