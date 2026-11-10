import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { it } from "node:test";
import { fixture, WORKSPACE } from "./fixture.ts";
import { profiles, stored } from "./output.ts";

for (const jobs of [4, 8]) {
  it(
    `indexes forty repositories with ${jobs} workers in one real CLI command and exits`,
    { timeout: 30000 },
    async (test) => {
      const input = fixture(test, 40);
      process.env.FILEGRAPH_JOBS = String(jobs);

      const child = spawn(
        process.execPath,
        [
          "--import",
          "tsx",
          path.join(WORKSPACE, "src/index.ts"),
          ...input.roots.map((root) => root.path),
        ],
        { cwd: input.directory, env: { ...process.env }, stdio: "pipe" },
      );

      test.after(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
      });

      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");

      child.stdout.on("data", (text: string) => {
        stdout += text;
      });

      child.stderr.on("data", (text: string) => {
        stderr += text;
      });

      const code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });

      assert.equal(
        code,
        0,
        stderr,
      );

      assertProfiles(stdout, jobs);

      const actual = stored(
        input.directory,
        "repo-0",
        input.roots,
      );

      assert.equal(actual.files, 40);
      assert.equal(Object.keys(actual.facts).length, 40);

      for (const files of Object.values(actual.facts)) {
        const call = files["index.ts"]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "exact",
        );

        assert.equal(call?.origin?.file, "index.ts");
        assert.ok(call?.origin?.symbol);
      }
    },
  );
}

function assertProfiles(stdout: string, jobs: number): void {
  const pipeline = profiles(stdout, "profile pipeline ");
  const semantic = profiles(stdout, "profile ts ");
  const resources = profiles(stdout, "profile service ");
  assert.equal(pipeline.length, 1);
  assert.equal(pipeline[0]!.jobs, jobs);
  assert.equal(pipeline[0]!.roots, 40);
  assert.equal(pipeline[0]!.files, 40);
  assert.equal(semantic.length, 1);
  assert.equal(semantic[0]!.executor, "threads");
  assert.equal(semantic[0]!.workerCount, jobs);
  assert.equal(semantic[0]!.jobCount, 40);
  assert.ok(Number(semantic[0]!.sharedSourceBytes) > 0);

  const workerMemory = semantic[0]!.workerMemory;
  assert.ok(Array.isArray(workerMemory));
  assert.equal(workerMemory.length, jobs);

  for (const worker of workerMemory) {
    assert.ok(Number(worker.peakHeapBytes) > 0);
    assert.ok(Number(worker.peakProgramCount) >= 1);
    assert.ok(Number(worker.peakSourceFileCount) >= 1);
    assert.ok(Number(worker.peakSourceBytes) > 0);
    assert.ok(Number(worker.peakConfiguredRootCount) >= 1);
  }

  assert.equal(resources.length, 1);

  assert.ok(Number(resources[0]!.wallMs) >= Number(pipeline[0]!.totalMs));

  assert.ok(Number(resources[0]!.userCpuMs) > 0);
  assert.ok(Number(resources[0]!.systemCpuMs) >= 0);
  assert.ok(Number(resources[0]!.peakRssBytes) > 0);

  assert.ok(
    Number(resources[0]!.processPeakRssBytes) >=
      Number(resources[0]!.peakRssBytes),
  );

  assert.ok(Number(resources[0]!.rssSamples) >= 2);
}
