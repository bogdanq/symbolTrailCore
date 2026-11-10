import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../file-graph/build.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { buildGitMap, finishGitMap } from "./build-git.ts";
import { buildFactsMap } from "../fact-graph/builder/build.ts";
import type { GitCommit } from "./git-types.ts";

function git(root: string, args: string[]): string {
  return execFileSync(
    "git",
    args,
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
}

function metadataProcessCount(tracePath: string): number {
  return fs
    .readFileSync(tracePath, "utf8")
    .trim()
    .split("\n")
    .filter((line) => {
      const entry: unknown = JSON.parse(line);

      return (
        typeof entry === "object" &&
        entry !== null &&
        "event" in entry &&
        entry.event === "start" &&
        "argv" in entry &&
        Array.isArray(entry.argv) &&
        entry.argv.includes("log")
      );
    }).length;
}

it("loads blame commit metadata in a batch without losing messages or dirty lines", async (test) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-map-batch-"));
  const tracePath = path.join(root, "git-trace.jsonl");
  const previousTrace = process.env.GIT_TRACE2_EVENT;

  try {
    git(root, ["init"]);
    git(root, ["config", "user.email", "batch@example.test"]);
    git(root, ["config", "user.name", "Автор 😀"]);
    git(root, ["config", "commit.gpgsign", "false"]);

    const source: string[] = [];
    const expected: Record<string, GitCommit> = {};

    for (let index = 0; index < 6; index++) {
      source.push(`export const value${index} = ${index};`);
      fs.writeFileSync(path.join(root, "a.js"), `${source.join("\n")}\n`);
      git(root, ["add", "a.js"]);

      git(root, [
        "commit",
        "--date=2026-01-02T03:04:05-05:00",
        "-m",
        `GRAPH-${index + 1}: строка 😀\n\nПодробности\nвторая строка`,
      ]);

      const sha = git(root, ["rev-parse", "HEAD"]).trim();

      const [author = "", at = "", message = ""] = git(root, [
        "log",
        "-1",
        "--format=%an%x00%aI%x00%B",
        sha,
      ]).split("\0");

      expected[sha] = { author, at, message: message.trimEnd() };
    }

    fs.appendFileSync(path.join(root, "a.js"), "export const dirty = true;\n");
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    process.env.GIT_TRACE2_EVENT = tracePath;

    const { gitMap, issueMap } = await buildGitMap({
      fileMap,
      factsMap: {},
      gitCwd: root,
      issue: { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" },
    });

    assert.deepEqual(gitMap.commits, expected);
    const ranges = gitMap.blame["a.js"];

    assert.equal(ranges?.length, 7);
    assert.equal(ranges?.[ranges.length - 1]?.sha, "0".repeat(40));
    assert.equal(gitMap.commits["0".repeat(40)], undefined);
    assert.equal(Object.keys(issueMap.issues).length, 6);

    const logProcesses = metadataProcessCount(tracePath);

    test.diagnostic(`metadata git processes: ${logProcesses} for 6 commits`);

    assert.equal(logProcesses, 1);
  }

  finally {
    if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;

    else process.env.GIT_TRACE2_EVENT = previousTrace;

    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("keeps every commit when metadata spans multiple bounded batches", async (test) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-map-many-"));
  const tracePath = path.join(root, "git-trace.jsonl");
  const previousTrace = process.env.GIT_TRACE2_EVENT;

  try {
    git(root, ["init"]);

    let history = "";
    let source = "";
    const count = 129;

    for (let index = 0; index < count; index++) {
      source += `export const value${index} = ${index};\n`;
      const message = `Commit ${index}\n`;

      history += [
        "commit refs/heads/main",
        `mark :${index + 1}`,
        "committer Batch <batch@example.test> 1767323045 +0000",
        `data ${Buffer.byteLength(message)}`,
        message.trimEnd(),
        ...(index > 0 ? [`from :${index}`] : []),
        "M 100644 inline a.js",
        `data ${Buffer.byteLength(source)}`,
        source,
      ].join("\n");
    }

    execFileSync(
      "git",
      ["fast-import", "--quiet"],
      {
        cwd: root,
        input: history,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );

    git(root, ["checkout", "main"]);
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    process.env.GIT_TRACE2_EVENT = tracePath;

    const { gitMap } = await buildGitMap({
      fileMap,
      factsMap: {},
      gitCwd: root,
    });

    const messages = new Set(
      Object.values(gitMap.commits).map((commit) => commit.message),
    );

    const logProcesses = metadataProcessCount(tracePath);

    assert.equal(Object.keys(gitMap.commits).length, count);
    assert.equal(messages.size, count);

    for (let index = 0; index < count; index++) {
      assert.ok(messages.has(`Commit ${index}`));
    }

    test.diagnostic(
      `metadata git processes: ${logProcesses} for ${count} commits`,
    );

    assert.equal(logProcesses, 2);
  }

  finally {
    if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;

    else process.env.GIT_TRACE2_EVENT = previousTrace;

    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("keeps available commit metadata when one blamed commit disappears", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-map-missing-"));

  try {
    git(root, ["init"]);
    git(root, ["config", "user.email", "batch@example.test"]);
    git(root, ["config", "user.name", "Автор"]);
    git(root, ["config", "commit.gpgsign", "false"]);

    const shas: string[] = [];
    const source: string[] = [];

    for (let index = 0; index < 3; index++) {
      source.push(`export const value${index} = ${index};`);
      fs.writeFileSync(path.join(root, "a.js"), `${source.join("\n")}\n`);
      git(root, ["add", "a.js"]);
      git(root, ["commit", "-m", `Commit ${index}`]);
      shas.push(git(root, ["rev-parse", "HEAD"]).trim());
    }

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const missing = shas[1]!;

    const { gitMap } = await buildGitMap({
      fileMap,
      factsMap: {},
      gitCwd: root,
      onBlame: () => {
        // Blame уже получил sha; удаление объекта имитирует ошибку следующей фазы.
        fs.unlinkSync(
          path.join(
            root,
            ".git",
            "objects",
            missing.slice(0, 2),
            missing.slice(2),
          ),
        );
      },
    });

    assert.equal(gitMap.blame["a.js"]?.length, 3);
    assert.deepEqual(Object.keys(gitMap.commits), [shas[0], shas[2]]);
    assert.equal(gitMap.commits[shas[0]!]?.message, "Commit 0");
    assert.equal(gitMap.commits[shas[2]!]?.message, "Commit 2");
    assert.equal(gitMap.commits[missing], undefined);
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("uses incremental ranges while retaining the complete Git map for repeated and dirty lines", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-compact-blame-"));
  const tracePath = path.join(root, "git-trace.jsonl");
  const previousTrace = process.env.GIT_TRACE2_EVENT;

  try {
    git(root, ["init"]);
    git(root, ["config", "user.email", "compact@example.test"]);
    git(root, ["config", "user.name", "Автор 😀"]);
    git(root, ["config", "commit.gpgsign", "false"]);

    const lines = Array.from(
      { length: 1024 },
      (_, index) => `export const value${index} = "строка 😀 ${index}";`,
    );

    const file = path.join(root, "a.js");
    fs.writeFileSync(file, `${lines.join("\n")}\n`);
    git(root, ["add", "a.js"]);
    git(root, ["commit", "-m", "GRAPH-1 initial\n\nПервая версия 😀"]);
    const first = git(root, ["rev-parse", "HEAD"]).trim();
    lines[17] = "export function changed17() { return 'новая 😀'; }";
    lines[500] = "export function changed500() { return 'строка'; }";
    fs.writeFileSync(file, `${lines.join("\n")}\n`);
    git(root, ["add", "a.js"]);
    git(root, ["commit", "-m", "GRAPH-2 changes\n\nДве строки"]);
    const second = git(root, ["rev-parse", "HEAD"]).trim();
    lines[900] = "export function dirty() { return 'не сохранено'; }";
    fs.writeFileSync(file, `${lines.join("\n")}\n`);

    const oldOutput = git(root, ["blame", "--line-porcelain", "--", file]);
    const compactOutput = git(root, ["blame", "--porcelain", "--", file]);
    const incrementalOutput = git(root, ["blame", "--incremental", "--", file]);

    assert.ok(
      Buffer.byteLength(incrementalOutput) < Buffer.byteLength(oldOutput) / 2,
    );

    assert.ok(
      Buffer.byteLength(incrementalOutput) < Buffer.byteLength(compactOutput),
    );

    const metadata: Record<string, GitCommit> = {};

    for (const sha of [first, second]) {
      const [author = "", at = "", message = ""] = git(root, [
        "log",
        "-1",
        "--format=%an%x00%aI%x00%B",
        sha,
      ]).split("\0");

      metadata[sha] = { author, at, message: message.trimEnd() };
    }

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap, { deferTypes: true });
    const issue = { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" };

    const expected = finishGitMap(
      fileMap,
      factsMap,
      {
        blame: {
          "a.js": [
            { start: 1, end: 17, sha: first },
            { start: 18, end: 18, sha: second },
            { start: 19, end: 500, sha: first },
            { start: 501, end: 501, sha: second },
            { start: 502, end: 900, sha: first },
            { start: 901, end: 901, sha: "0".repeat(40) },
            { start: 902, end: 1024, sha: first },
          ],
        },
        commits: metadata,
        blameIds: ["a.js"],
      },
      issue,
    );

    process.env.GIT_TRACE2_EVENT = tracePath;

    const actual = await buildGitMap({
      fileMap,
      factsMap,
      gitCwd: root,
      issue,
    });

    assert.deepEqual(actual, expected);

    const tracedIncrementalBlame = fs
      .readFileSync(tracePath, "utf8")
      .trim()
      .split("\n")
      .some((line) => {
        const row: unknown = JSON.parse(line);

        return (
          row !== null &&
          typeof row === "object" &&
          "event" in row &&
          row.event === "start" &&
          "argv" in row &&
          Array.isArray(row.argv) &&
          row.argv.includes("blame") &&
          row.argv.includes("--incremental") &&
          !row.argv.includes("--line-porcelain")
        );
      });

    assert.equal(tracedIncrementalBlame, true);
  }

  finally {
    if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;

    else process.env.GIT_TRACE2_EVENT = previousTrace;

    fs.rmSync(root, { recursive: true, force: true });
  }
});
