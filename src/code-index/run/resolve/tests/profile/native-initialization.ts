import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";

export async function nativeInitialization(test: TestContext) {
  const snapshots = nativeFixture(test);

  const lines: string[] = [];

  test.mock.method(
    console,
    "log",
    (line: string) => lines.push(line),
  );

  const unprofiled = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 1 },
  );

  assert.equal(lines.length, 0);
  process.env.FILEGRAPH_PROFILE = "1";

  const profiled = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    { jobs: 2, schedule: "files" },
  );

  assert.deepEqual(profiled, unprofiled);
  assert.equal(lines.length, 1);
  assert.ok(lines[0]!.startsWith("profile ts "));

  const profile = JSON.parse(
    lines[0]!.slice("profile ts ".length),
  ) as ResolveProfile;

  assertNativeProfile(profile);

  assert.equal(lines[0]!.includes("facts"), false);
}

function nativeFixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ts-profile-"));

  const environment = {
    profile: process.env.FILEGRAPH_PROFILE,
    jobs: process.env.FILEGRAPH_JOBS,
  };

  process.env.FILEGRAPH_JOBS = "2";
  delete process.env.FILEGRAPH_PROFILE;

  test.after(() => {
    if (environment.profile === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = environment.profile;

    if (environment.jobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = environment.jobs;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  for (let index = 0; index < 4; index += 1) {
    fs.writeFileSync(
      path.join(directory, `file-${index}.ts`),
      `export function make${index}() { return { exact${index}() {} }; }\nmake${index}().exact${index}();`,
    );
  }

  const snapshots = [
    {
      name: "app",
      path: directory,
      fileMap: buildFileGraph(directory, createJavascriptPack(directory))
        .fileMap,
    },
  ];

  return snapshots;
}

function assertNativeProfile(profile: ResolveProfile): void {
  assert.equal(profile.jobCount, 4);
  assert.equal(profile.workerCount, 2);
  assert.equal(profile.executor, "threads");
  assert.equal(profile.sharedFileCount, 4);
  assert.ok(profile.sharedSourceBytes! > 0);
  assert.equal(profile.rootContextOpens, 2);
  assert.equal(profile.rootContextCloses, 2);

  assert.deepEqual(profile.rootContexts, [
    { name: "app", opens: 2, closes: 2 },
  ]);

  assert.equal(profile.nativeSessionCount, 2);
  assert.equal(profile.nativeSessions.length, 2);

  assert.equal(
    profile.nativeSessionInitMs,
    profile.nativeSessions.reduce(
      (sum, session) => sum + session.milliseconds,
      0,
    ),
  );

  assert.ok(profile.nativeSessionInitMs > 0);
  assert.ok(profile.taskElapsedMs >= profile.nativeSessionInitMs);
  assert.ok(profile.resolveWallMs > 0);
  assert.ok(profile.workerStartupMs > 0);
  assert.ok(profile.mergeMs > 0);
  assert.ok(profile.shutdownMs > 0);
  assert.ok(profile.projectPlanningMs > 0);
  assert.ok(profile.sharedSourcesMs > 0);
  assert.equal(profile.workerAcquireMs, 0);
  assert.ok(profile.totalMs >= profile.resolveWallMs + profile.workerStartupMs);
  assert.equal(profile.workers.length, 2);

  assert.equal(
    new Set(profile.workers.map((worker) => worker.threadId)).size,
    2,
  );

  for (const worker of profile.workers) {
    assert.equal(worker.pid, process.pid);
    assert.ok(worker.threadId! > 0);
    assert.ok(worker.forkMs > 0);
    assert.ok(worker.initSendMs > 0);
    assert.ok(worker.initSendAckMs! > 0);
    assert.ok(worker.initMs! > 0);
    assert.ok(worker.readyMs! >= worker.initMs!);
  }
}
