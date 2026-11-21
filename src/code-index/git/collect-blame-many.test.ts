/** Общая стадия Git: реальные диапазоны, контекст репозитория и единый лимит. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { collectBlame } from "./collect-blame.ts";
import { collectBlameMany, type BlameInput } from "./collect-blame-many.ts";
import type { RepoIndex } from "../file-graph/repo/repo-index.ts";
import { runGitStage } from "../run/pipeline/stages/git.ts";
import { IndexProgress } from "../run/storage/index-progress.ts";

function git(cwd: string, args: string[]): string {
  return execFileSync(
    "git",
    args,
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

function repository(
  parent: string,
  name: string,
  files: Record<string, string>,
): BlameInput {
  const gitCwd = path.join(parent, name);
  fs.mkdirSync(gitCwd);
  git(gitCwd, ["init"]);
  git(gitCwd, ["config", "user.name", name]);
  git(gitCwd, ["config", "user.email", `${name}@example.test`]);
  git(gitCwd, ["config", "commit.gpgsign", "false"]);

  for (const [id, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(gitCwd, id), source);
  }

  if (Object.keys(files).length > 0) {
    git(gitCwd, ["add", "."]);
    git(gitCwd, ["commit", "-m", `${name}: сообщение\n\nПодробности`]);
  }

  return {
    name,
    gitCwd,
    files: Object.keys(files).map((id) => ({
      id,
      absPath: path.join(gitCwd, id),
    })),
  };
}

it("keeps repository identities, file order, dirty lines and metadata in one stage", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blame-many-"));

  try {
    const left = repository(
      root,
      "left",
      {
        "same.ts": "export const left = 1;\n",
        "other.js": "export default 2;\n",
      },
    );

    const right = repository(
      root,
      "right",
      {
        "same.ts": "export const right = 3;\n",
      },
    );

    fs.appendFileSync(left.files[0]!.absPath, "export const dirty = 4;\n");

    const expectedLeft = await collectBlame(left.gitCwd, left.files);
    const expectedRight = await collectBlame(right.gitCwd, right.files);
    const ticks: string[] = [];
    const spans: { repo: string; ms: number }[] = [];

    const actual = await collectBlameMany(
      [left, right],
      (repo) => ticks.push(repo),
      { limit: 2, onSpan: (repo, ms) => spans.push({ repo, ms }) },
    );

    assert.deepEqual([...actual.keys()], ["left", "right"]);
    assert.deepEqual(actual.get("left"), expectedLeft);
    assert.deepEqual(actual.get("right"), expectedRight);
    assert.deepEqual(ticks.sort(), ["left", "left", "right"]);

    assert.equal(
      actual.get("left")?.blame["same.ts"]?.[1]?.sha,
      "0".repeat(40),
    );

    assert.equal(Object.keys(actual.get("left")!.commits).length, 1);
    assert.equal(Object.keys(actual.get("right")!.commits).length, 1);
    assert.equal(Object.values(actual.get("left")!.commits)[0]?.author, "left");

    assert.equal(
      Object.values(actual.get("right")!.commits)[0]?.author,
      "right",
    );

    assert.equal(spans.filter(({ repo }) => repo === "left").length, 1);
    assert.equal(spans.filter(({ repo }) => repo === "right").length, 1);
    assert.ok(spans.every(({ ms }) => Number.isFinite(ms) && ms >= 0));
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("skips non-Git roots and retains empty slices and missing-file results", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blame-many-empty-"));

  try {
    const empty = repository(
      root,
      "empty",
      {},
    );

    const missing = repository(
      root,
      "missing",
      {},
    );

    missing.files = [
      { id: "absent.ts", absPath: path.join(missing.gitCwd, "absent.ts") },
    ];

    const nonGit = path.join(root, "plain");
    fs.mkdirSync(nonGit);
    fs.writeFileSync(path.join(nonGit, "same.ts"), "export default 1;\n");
    const ticks: string[] = [];

    const actual = await collectBlameMany(
      [
        empty,
        missing,
        {
          name: "plain",
          gitCwd: nonGit,
          files: [{ id: "same.ts", absPath: path.join(nonGit, "same.ts") }],
        },
      ],
      (repo) => ticks.push(repo),
    );

    assert.deepEqual([...actual.keys()], ["empty", "missing"]);

    assert.deepEqual(actual.get("empty"), {
      blame: {},
      commits: {},
      blameIds: [],
    });

    assert.deepEqual(actual.get("missing"), {
      blame: {},
      commits: {},
      blameIds: ["absent.ts"],
    });

    assert.deepEqual(ticks, ["missing"]);
    assert.deepEqual(await collectBlameMany([]), new Map());
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

type GitEvent = {
  type: "start" | "end";
  pid: number;
  cwd: string;
  command: string;
  at: number;
};

function readEvents(file: string): GitEvent[] {
  return fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const row: unknown = JSON.parse(line);

      assert.ok(row && typeof row === "object");
      assert.ok("type" in row && (row.type === "start" || row.type === "end"));
      assert.ok("pid" in row && typeof row.pid === "number");
      assert.ok("cwd" in row && typeof row.cwd === "string");
      assert.ok("command" in row && typeof row.command === "string");
      assert.ok("at" in row && typeof row.at === "number");

      return row as GitEvent;
    });
}

function readProfile(line: string): Record<string, unknown> {
  assert.ok(line.startsWith("profile git "));
  const value: unknown = JSON.parse(line.slice("profile git ".length));
  assert.ok(value && typeof value === "object" && !Array.isArray(value));

  return value as Record<string, unknown>;
}

it("shares one Git limit and gives idle slots to files from a remaining repository", async (test) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blame-many-limit-"));
  const previousPath = process.env.PATH;
  const previousJobs = process.env.FILEGRAPH_GIT_JOBS;
  const previousProfile = process.env.FILEGRAPH_PROFILE;

  try {
    const realGit = execFileSync(
      "which",
      ["git"],
      { encoding: "utf8" },
    ).trim();

    const first = repository(
      root,
      "first",
      { "same.ts": "export default 1;\n" },
    );

    const second = repository(
      root,
      "second",
      {
        "same.ts": "export default 2;\n",
        "other.ts": "export default 3;\n",
        "last.ts": "export default 4;\n",
      },
    );

    const bin = path.join(root, "bin");
    const events = path.join(root, "events.jsonl");
    fs.mkdirSync(bin);

    fs.writeFileSync(
      path.join(bin, "git"),
      `#!${process.execPath}
const fs = require("node:fs");
const { execFile } = require("node:child_process");
const args = process.argv.slice(2);
const event = { pid: process.pid, cwd: process.cwd(), command: args[0] };
const record = (type) => fs.appendFileSync(${JSON.stringify(events)}, JSON.stringify({ ...event, type, at: Date.now() }) + "\\n");
record("start");
setTimeout(() => execFile(${JSON.stringify(realGit)}, args, { encoding: "utf8" }, (error, stdout, stderr) => {
  record("end");
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = error ? 1 : 0;
}), 60);
`,
      { mode: 0o755 },
    );

    process.env.PATH = `${bin}${path.delimiter}${previousPath ?? ""}`;
    process.env.FILEGRAPH_GIT_JOBS = "2";
    process.env.FILEGRAPH_PROFILE = "1";
    const profileLines: string[] = [];

    test.mock.method(
      console,
      "log",
      (...args: unknown[]) => {
        profileLines.push(args.map(String).join(" "));
      },
    );

    const spans = new Map<string, number>();
    const started = performance.now();

    const actual = await collectBlameMany(
      [first, second],
      undefined,
      { limit: 2, onSpan: (repo, ms) => spans.set(repo, ms) },
    );

    const elapsed = performance.now() - started;
    const active = new Set<number>();
    const secondBlames = new Set<number>();
    const secondCwd = fs.realpathSync(second.gitCwd);
    const recorded = readEvents(events);
    let maximum = 0;
    let secondMaximum = 0;

    for (const event of recorded) {
      if (event.type === "start") {
        active.add(event.pid);
        maximum = Math.max(maximum, active.size);

        if (event.command === "blame" && event.cwd === secondCwd) {
          secondBlames.add(event.pid);
          secondMaximum = Math.max(secondMaximum, secondBlames.size);
        }
      }

      else {
        active.delete(event.pid);
        secondBlames.delete(event.pid);
      }
    }

    assert.equal(
      maximum,
      2,
      "the complete Git stage must share its limit",
    );

    assert.equal(
      secondMaximum,
      2,
      "remaining files must use both available slots",
    );

    assert.equal(active.size, 0);
    assert.equal(actual.get("first")?.blameIds.length, 1);
    assert.equal(actual.get("second")?.blameIds.length, 3);
    assert.equal(Object.keys(actual.get("second")!.commits).length, 1);

    assert.equal(profileLines.length, 1);
    const profile = readProfile(profileLines[0]!);
    assert.equal(profile.repositories, 2);
    assert.equal(profile.files, 4);
    assert.equal(profile.gitChecksStarted, 2);
    assert.equal(profile.blameTasksStarted, 4);
    assert.equal(profile.metadataBatchesStarted, 2);
    assert.equal(profile.limit, 2);

    const measurements = [
      "totalMs",
      "gitChecksMs",
      "fileBlameMs",
      "rangeAggregationMs",
      "commitMetadataMs",
      "resultMergeMs",
    ].map((key) => {
      const value = profile[key];

      assert.ok(
        typeof value === "number" && Number.isFinite(value) && value >= 0,
      );

      return value;
    });

    assert.ok(measurements[0]! <= elapsed);

    assert.ok(
      Math.abs(
        measurements[0]! -
          measurements.slice(1).reduce((sum, ms) => sum + ms, 0),
      ) < 0.01,
      "profile phases must cover the whole Git stage wall time",
    );

    assert.ok(typeof profile.fileTaskMs === "number" && profile.fileTaskMs > 0);

    for (const input of [first, second]) {
      const cwd = fs.realpathSync(input.gitCwd);

      const timestamps = recorded
        .filter((event) => event.cwd === cwd)
        .map((event) => event.at);

      const measured = spans.get(input.name);
      assert.equal(typeof measured, "number");

      assert.ok(
        measured! >= Math.max(...timestamps) - Math.min(...timestamps),
        "repository time must cover its first Git check through its last command",
      );

      assert.ok(
        measured! <= elapsed,
        "parallel task runtimes must not be added to the elapsed stage time",
      );
    }

    assert.equal(
      recorded.filter(
        (event) => event.type === "start" && event.command === "log",
      ).length,
      2,
    );
  }

  finally {
    if (previousPath === undefined) delete process.env.PATH;

    else process.env.PATH = previousPath;

    if (previousJobs === undefined) delete process.env.FILEGRAPH_GIT_JOBS;

    else process.env.FILEGRAPH_GIT_JOBS = previousJobs;

    if (previousProfile === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previousProfile;

    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("emits a Git profile only when explicitly enabled", async (test) => {
  const previousProfile = process.env.FILEGRAPH_PROFILE;
  const lines: string[] = [];

  test.mock.method(
    console,
    "log",
    (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    },
  );

  try {
    delete process.env.FILEGRAPH_PROFILE;
    await collectBlameMany([]);
    assert.deepEqual(lines, []);
    process.env.FILEGRAPH_PROFILE = "1";
    await collectBlameMany([]);
    assert.equal(lines.length, 1);
    const profile = readProfile(lines[0]!);
    assert.equal(profile.files, 0);
    assert.equal(profile.gitChecksStarted, 0);
    assert.equal(profile.blameTasksStarted, 0);
    assert.equal(profile.metadataBatchesStarted, 0);
  }

  finally {
    if (previousProfile === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previousProfile;
  }
});

it("disables the Git stage without starting Git commands or rendering blame progress", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blame-disabled-"));
  const previousPath = process.env.PATH;

  try {
    const bin = path.join(root, "bin");
    const called = path.join(root, "git-called");
    fs.mkdirSync(bin);

    fs.writeFileSync(
      path.join(bin, "git"),
      `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(called)}, "called");
process.exitCode = 1;
`,
      { mode: 0o755 },
    );

    process.env.PATH = `${bin}${path.delimiter}${previousPath ?? ""}`;
    const output: string[] = [];

    const progress = new IndexProgress({
      isTTY: false,
      write: (text) => output.push(text),
    });

    const index: RepoIndex = {
      meta: { root, roots: [] },
      parsed: { app: new Map() },
      plans: { app: null },
      quiet: { app: false },
      snapshots: [
        {
          name: "app",
          path: root,
          fileMap: {
            "same.ts": {
              id: "same.ts",
              absPath: path.join(root, "same.ts"),
              in: [],
              out: [],
              exports: {},
            },
          },
        },
      ],
    };

    const result = await runGitStage(
      index,
      progress,
      false,
    );

    assert.deepEqual(result.collected, new Map());
    assert.deepEqual(result.milliseconds, new Map());
    assert.deepEqual(output, []);
    assert.equal(fs.existsSync(called), false);
  }

  finally {
    if (previousPath === undefined) delete process.env.PATH;

    else process.env.PATH = previousPath;

    fs.rmSync(root, { recursive: true, force: true });
  }
});
