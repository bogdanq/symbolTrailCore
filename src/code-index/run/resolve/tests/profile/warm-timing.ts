import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { WarmPoolCapacity } from "../../pool/warm-capacity.ts";
import { WarmSemanticPool } from "../../pool/warm-pool.ts";
import { withWarmSemanticPool } from "../../pool/warm-scope.ts";
import { WarmSlot } from "../../pool/warm-slot.ts";
import type { ResolveProfile } from "../../profile.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";

function gate() {
  let open: () => void;

  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { promise, open: () => open() };
}

export async function warmTiming(
  test: TestContext,
  retain = false,
): Promise<void> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "warm-ts-timing-"));
  const previous = process.env.FILEGRAPH_PROFILE;
  process.env.FILEGRAPH_PROFILE = "1";

  const pool = new WarmSemanticPool({
    jobs: 1,
    memoryBytes: 1024 ** 3,
    retain,
  });

  test.after(async () => {
    await pool.close();

    if (previous === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previous;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  fs.writeFileSync(
    path.join(directory, "index.ts"),
    "export function make() { return { exact() {} }; } make().exact();",
  );

  fs.writeFileSync(
    path.join(directory, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { noLib: true, types: [] } }),
  );

  const snapshots = [
    {
      name: "app",
      path: directory,
      fileMap: buildFileGraph(directory, createJavascriptPack(directory))
        .fileMap,
    },
  ];

  const waitingAcquire = gate();
  const acquire = gate();
  const waitingInit = gate();
  const initialize = gate();
  const marks = { acquired: 100, ready: 300, resolved: 500, released: 900 };
  let clock = 0;
  let completed = false;
  let releases = 0;
  const lines: string[] = [];

  test.mock.method(
    performance,
    "now",
    () => clock,
  );

  test.mock.method(
    console,
    "log",
    (line: string) => lines.push(line),
  );

  const originalAcquire = WarmPoolCapacity.prototype.acquire;

  test.mock.method(
    WarmPoolCapacity.prototype,
    "acquire",
    async function (
      this: WarmPoolCapacity,
      ...args: Parameters<WarmPoolCapacity["acquire"]>
    ) {
      waitingAcquire.open();
      await acquire.promise;
      await originalAcquire.apply(this, args);
      clock = marks.acquired;
    },
  );

  const originalChannel = WarmSlot.prototype.channel;

  test.mock.method(
    WarmSlot.prototype,
    "channel",
    function (
      this: WarmSlot,
      ...args: Parameters<WarmSlot["channel"]>
    ): ReturnType<WarmSlot["channel"]> {
      const channel = originalChannel.apply(this, args);

      return {
        ...channel,
        send(message, callback) {
          if (message.type === "init") {
            waitingInit.open();

            void initialize.promise.then(() => {
              clock = marks.ready;
              channel.send(message, callback);
            });

            return;
          }

          clock = marks.resolved;

          return channel.send(message, callback);
        },
      };
    },
  );

  const originalRelease = WarmSlot.prototype.release;

  test.mock.method(
    WarmSlot.prototype,
    "release",
    async function (this: WarmSlot, ...args: Parameters<WarmSlot["release"]>) {
      releases += 1;
      await originalRelease.apply(this, args);
      clock = marks.released;
    },
  );

  const running = withWarmSemanticPool(pool, () =>
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 1 },
    ),
  ).then((result) => {
    completed = true;

    return result;
  });

  await Promise.race([waitingAcquire.promise, running]);
  assert.equal(completed, false);
  acquire.open();
  await Promise.race([waitingInit.promise, running]);
  assert.equal(completed, false);
  initialize.open();
  const result = await running;

  assert.ok(
    result.app?.["index.ts"]?.facts.some((fact) => fact.name === "exact"),
  );

  assert.equal(lines.length, 1);

  const profile = JSON.parse(
    lines[0]!.slice("profile ts ".length),
  ) as ResolveProfile;

  assert.equal(profile.workerAcquireMs, marks.acquired);
  assert.equal(profile.workerStartupMs, marks.ready - marks.acquired);
  assert.equal(profile.resolveWallMs, marks.resolved - marks.ready);
  assert.equal(profile.shutdownMs, marks.released - marks.resolved);
  assert.equal(releases, 1);
  assert.equal(profile.rootContextOpens, 1);
  assert.equal(profile.rootContextCloses, profile.rootContextOpens);

  assert.deepEqual(profile.rootContexts, [
    { name: "app", opens: 1, closes: 1 },
  ]);

  const phases =
    profile.prepareFactsMs +
    profile.prepareJobsMs +
    profile.contextBuildMs +
    profile.projectPlanningMs +
    profile.sharedSourcesMs +
    profile.workerAcquireMs +
    profile.workerStartupMs +
    profile.resolveWallMs +
    profile.shutdownMs;

  assert.equal(profile.totalMs, phases);
  assert.equal(profile.totalMs, marks.released);
}
