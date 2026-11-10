/** Публичный запуск Git делит бюджет и возвращает слоты после ошибок. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { runGitAsync } from "./git-run.ts";
import { withJobBudget } from "../run/jobs/pool.ts";

type GitEvent = { type: "start" | "end"; pid: number; cwd: string };

function fixture(test: TestContext, capacity: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-budget-"));
  const previousPath = process.env.PATH;
  const previousJobs = process.env.FILEGRAPH_GIT_JOBS;

  const realGit = execFileSync(
    "which",
    ["git"],
    { encoding: "utf8" },
  ).trim();

  const bin = path.join(root, "bin");
  const events = path.join(root, "events.jsonl");
  fs.mkdirSync(bin);

  fs.writeFileSync(
    path.join(bin, "git"),
    `#!${process.execPath}
const fs = require("node:fs");
const { execFile } = require("node:child_process");
const event = { pid: process.pid, cwd: process.cwd() };
const record = (type) => fs.appendFileSync(${JSON.stringify(events)}, JSON.stringify({ ...event, type }) + "\\n");
record("start");
setTimeout(() => execFile(${JSON.stringify(realGit)}, process.argv.slice(2), { encoding: "utf8" }, (error, stdout, stderr) => {
  record("end");
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = error ? 1 : 0;
}), 60);
`,
    { mode: 0o755 },
  );

  process.env.PATH = `${bin}${path.delimiter}${previousPath ?? ""}`;
  process.env.FILEGRAPH_GIT_JOBS = capacity;

  test.after(() => {
    if (previousPath === undefined) delete process.env.PATH;

    else process.env.PATH = previousPath;

    if (previousJobs === undefined) delete process.env.FILEGRAPH_GIT_JOBS;

    else process.env.FILEGRAPH_GIT_JOBS = previousJobs;

    fs.rmSync(root, { recursive: true, force: true });
  });

  return { root, events };
}

function readEvents(file: string): GitEvent[] {
  return fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const value: unknown = JSON.parse(line);

      assert.ok(value && typeof value === "object");

      assert.ok(
        "type" in value && (value.type === "start" || value.type === "end"),
      );

      assert.ok("pid" in value && typeof value.pid === "number");
      assert.ok("cwd" in value && typeof value.cwd === "string");

      return value as GitEvent;
    });
}

function maximumConcurrency(events: GitEvent[]): number {
  const active = new Set<number>();
  let maximum = 0;

  for (const event of events) {
    if (event.type === "start") {
      active.add(event.pid);
      maximum = Math.max(maximum, active.size);
    }

    else active.delete(event.pid);
  }

  assert.equal(active.size, 0);

  return maximum;
}

it("bounds concurrent public Git calls across directories without IPC", async (test) => {
  const { root, events } = fixture(test, "2");
  const first = path.join(root, "first");
  const second = path.join(root, "second");
  fs.mkdirSync(first);
  fs.mkdirSync(second);

  const directories = [first, second, second, second, second];

  const results = await Promise.all(
    directories.map((cwd) => runGitAsync(cwd, ["--version"])),
  );

  assert.ok(results.every((result) => result?.startsWith("git version ")));
  const recorded = readEvents(events);
  assert.equal(maximumConcurrency(recorded), 2);

  assert.deepEqual(
    recorded
      .filter((event) => event.type === "start")
      .map((event) => event.cwd)
      .sort(),
    directories.map((cwd) => fs.realpathSync(cwd)).sort(),
  );
});

it("keeps public Git execution within the command budget despite a larger env override", async (test) => {
  const { root, events } = fixture(test, "8");

  const results = await withJobBudget(2, () =>
    Promise.all(
      Array.from({ length: 5 }, () => runGitAsync(root, ["--version"])),
    ),
  );

  assert.ok(results.every((result) => result?.startsWith("git version ")));
  assert.equal(maximumConcurrency(readEvents(events)), 2);
  assert.equal(process.env.FILEGRAPH_GIT_JOBS, "8");
});

it(
  "releases a single slot after spawn and Git failures so queued commands finish",
  { timeout: 5000 },
  async (test) => {
    const { root, events } = fixture(test, "1");

    const results = await Promise.all([
      runGitAsync(path.join(root, "missing"), ["--version"]),
      runGitAsync(root, ["not-a-git-command"]),
      runGitAsync(root, ["--version"]),
    ]);

    assert.equal(results[0], null);
    assert.equal(results[1], null);
    assert.match(results[2] ?? "", /^git version /);
    assert.equal(maximumConcurrency(readEvents(events)), 1);
  },
);

it("keeps the one-command fallback for an invalid configured budget", async (test) => {
  const { root, events } = fixture(test, "invalid");

  const results = await Promise.all([
    runGitAsync(root, ["--version"]),
    runGitAsync(root, ["--version"]),
  ]);

  assert.ok(results.every((result) => result?.startsWith("git version ")));
  assert.equal(maximumConcurrency(readEvents(events)), 1);
});
