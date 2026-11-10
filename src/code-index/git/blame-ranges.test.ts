import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { buildFileGraph } from "../file-graph/build.ts";
import { buildFactsMap } from "../fact-graph/builder/build.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { buildGitMap, finishGitMap } from "./build-git.ts";
import type { BlameRange, GitCommit } from "./git-types.ts";

function git(root: string, args: string[]): string {
  return execFileSync(
    "git",
    args,
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}

function initialize(root: string): void {
  fs.mkdirSync(root);
  git(root, ["init"]);
  git(root, ["config", "user.name", "Автор 😀"]);
  git(root, ["config", "user.email", "ranges@example.test"]);
  git(root, ["config", "commit.gpgsign", "false"]);
}

function commit(root: string, message: string): void {
  git(root, ["add", "."]);
  git(root, ["commit", "-m", message]);
}

function originalRanges(root: string, file: string): BlameRange[] {
  let text: string;

  try {
    text = git(root, ["blame", "--line-porcelain", "--", file]);
  }

  catch {
    // Файл без версии в HEAD сохраняет прежний пустой результат Git-слоя.
    return [];
  }

  const ranges: BlameRange[] = [];

  for (const line of text.split("\n")) {
    const match = /^([0-9a-f]{40,64}) \d+ (\d+)(?: \d+)?$/.exec(line);

    if (!match) continue;

    const finalLine = Number(match[2]);
    const previous = ranges[ranges.length - 1];

    if (
      previous &&
      previous.sha === match[1] &&
      previous.end + 1 === finalLine
    ) {
      previous.end = finalLine;
    }

    else ranges.push({ start: finalLine, end: finalLine, sha: match[1]! });
  }

  return ranges;
}

function expanded(ranges: readonly BlameRange[]): [number, string][] {
  const rows: [number, string][] = [];

  for (const range of ranges) {
    for (let line = range.start; line <= range.end; line++) {
      rows.push([line, range.sha]);
    }
  }

  return rows;
}

async function assertOriginalParity(root: string) {
  const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
  const factsMap = buildFactsMap(fileMap, { deferTypes: true });
  const blame: Record<string, BlameRange[]> = {};
  const commits: Record<string, GitCommit> = {};

  for (const file of Object.values(fileMap)) {
    const ranges = originalRanges(root, file.absPath);

    if (ranges.length > 0) blame[file.id] = ranges;

    for (const range of ranges) {
      if (/^0+$/.test(range.sha) || commits[range.sha]) continue;

      const [author = "", at = "", message = ""] = git(root, [
        "log",
        "-1",
        "--format=%an%x00%aI%x00%B",
        range.sha,
      ]).split("\0");

      commits[range.sha] = { author, at, message: message.trimEnd() };
    }
  }

  const expected = finishGitMap(
    fileMap,
    factsMap,
    { blame, commits, blameIds: Object.keys(fileMap) },
  );

  const actual = await buildGitMap({ fileMap, factsMap, gitCwd: root });
  assert.deepEqual(actual, expected);

  for (const file of Object.values(fileMap)) {
    assert.deepEqual(
      expanded(actual.gitMap.blame[file.id] ?? []),
      expanded(blame[file.id] ?? []),
    );
  }

  return actual.gitMap;
}

it("preserves every final-line SHA after moved lines, a rename and dirty Unicode edits", async () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "blame-moved-"));
  const root = path.join(host, "repo");

  try {
    initialize(root);

    const lines = Array.from(
      { length: 24 },
      (_, index) =>
        `export function value${index}() { return "ёж 😀 ${index}"; }`,
    );

    fs.writeFileSync(path.join(root, "a.js"), `${lines.join("\n")}\n`);
    commit(root, "initial");
    const moved = lines.splice(3, 8);

    lines.splice(
      15,
      0,
      ...moved,
    );

    fs.writeFileSync(path.join(root, "a.js"), `${lines.join("\n")}\n`);
    commit(root, "moved lines");
    git(root, ["mv", "a.js", "renamed.js"]);
    commit(root, "renamed");

    fs.appendFileSync(
      path.join(root, "renamed.js"),
      "export const dirty = 'ещё 😀';\n",
    );

    const result = await assertOriginalParity(root);

    assert.ok(
      result.blame["renamed.js"]?.some((range) => /^0+$/.test(range.sha)),
    );

    assert.ok(Object.keys(result.commits).length > 1);
  }

  finally {
    fs.rmSync(host, { recursive: true, force: true });
  }
});

it("retains zero SHAs for staged new files and empty fallback for untracked or empty files", async () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "blame-new-"));
  const root = path.join(host, "repo");

  try {
    initialize(root);
    fs.writeFileSync(path.join(root, "base.js"), "export const base = 1;\n");
    commit(root, "initial");

    fs.writeFileSync(
      path.join(root, "staged.js"),
      "export const staged = '😀';\n",
    );

    fs.writeFileSync(path.join(root, "empty.js"), "");
    git(root, ["add", "staged.js", "empty.js"]);

    fs.writeFileSync(
      path.join(root, "untracked.js"),
      "export const fresh = true;\n",
    );

    const result = await assertOriginalParity(root);

    assert.deepEqual(result.blame["staged.js"], [
      { start: 1, end: 1, sha: "0".repeat(40) },
    ]);

    assert.equal(result.blame["empty.js"], undefined);
    assert.equal(result.blame["untracked.js"], undefined);
  }

  finally {
    fs.rmSync(host, { recursive: true, force: true });
  }
});

it("preserves shallow-history boundary attribution", async () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "blame-shallow-"));
  const root = path.join(host, "source");
  const shallow = path.join(host, "shallow");

  try {
    initialize(root);
    fs.writeFileSync(path.join(root, "a.js"), "export const first = '😀';\n");
    commit(root, "initial");
    fs.appendFileSync(path.join(root, "a.js"), "export const second = 2;\n");
    commit(root, "second");

    git(host, [
      "clone",
      "--quiet",
      "--depth",
      "1",
      pathToFileURL(root).href,
      shallow,
    ]);

    const result = await assertOriginalParity(shallow);

    assert.equal(Object.keys(result.commits).length, 1);
    assert.equal(expanded(result.blame["a.js"] ?? []).length, 2);
  }

  finally {
    fs.rmSync(host, { recursive: true, force: true });
  }
});
