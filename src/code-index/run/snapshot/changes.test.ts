/** Покрытие blame не смешивается с актуальностью синтаксиса и флагом сбора истории. */
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { it, type TestContext } from "node:test";
import {
  contentHashOf,
  fileStampOf,
  type StoredRepoState,
} from "../../../sqlite/store.ts";
import { resolutionInputs } from "../../file-graph/watch.ts";
import { selectIndexChange } from "./changes.ts";

function fixture(test: TestContext, gitRepository = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blame-change-"));

  const git = (args: string[]) =>
    childProcess
      .execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
      .trim();

  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "a.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, "b.js"), "export const b = 2;\n");

  if (gitRepository) {
    git(["init", "-q"]);
    git(["config", "user.email", "fixture@example.test"]);
    git(["config", "user.name", "Fixture"]);
    git(["add", "."]);
    git(["commit", "-qm", "initial"]);
  }

  function state(headSha: string | null): StoredRepoState {
    return {
      headSha,
      configuration: resolutionInputs(root),
      parseMissing: [],
      files: Object.fromEntries(
        ["a.js", "b.js"].map((id) => {
          const absPath = path.join(root, id);
          const stamp = fileStampOf(absPath)!;

          return [
            id,
            {
              absPath,
              contentHash: contentHashOf(absPath),
              size: stamp.size,
              mtimeNs: stamp.mtimeNs,
            },
          ];
        }),
      ),
    };
  }

  return { root, git, state };
}

it("fills only missing blame on a clean Git snapshot without scheduling parse", (test) => {
  const { root, git, state } = fixture(test);
  const head = git(["rev-parse", "HEAD"]);

  const change = selectIndexChange({
    root,
    extensions: [".js"],
    prev: state(head),
    storedBlame: [{ file: "a.js", sha: head }],
  });

  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.files, []);
  assert.deepEqual(change.plan.blame, ["b.js"]);
});

it("does not inspect blame ancestors or demand missing history when collection is disabled", (test) => {
  const { root, git, state } = fixture(test);
  const head = git(["rev-parse", "HEAD"]);
  const previous = state(head);
  const original = childProcess.execFileSync;
  let ancestors = 0;

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  test.mock.method(
    childProcess,
    "execFileSync",
    (...parameters: Parameters<typeof original>) => {
      if (
        parameters[0] === "git" &&
        Array.isArray(parameters[1]) &&
        parameters[1].includes("rev-list")
      )
        ancestors += 1;

      return Reflect.apply(
        original,
        childProcess,
        parameters,
      );
    },
  );

  syncBuiltinESMExports();

  const change = selectIndexChange({
    root,
    extensions: [".js"],
    prev: previous,
    storedBlame: [{ file: "a.js", sha: "f".repeat(40) }],
    collectBlame: false,
  });

  assert.equal(change.kind, "quiet");
  assert.equal(ancestors, 0);
});

it("keeps committed-file blame invalidation when the same bytes were indexed before committing and collection is disabled", (test) => {
  const { root, git, state } = fixture(test);
  const oldHead = git(["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "a.js"), "export const a = 3;\n");
  const previous = state(oldHead);
  git(["add", "a.js"]);
  git(["commit", "-qm", "commit previously indexed bytes"]);

  const change = selectIndexChange({
    root,
    extensions: [".js"],
    prev: previous,
    storedBlame: [
      { file: "a.js", sha: oldHead },
      { file: "b.js", sha: oldHead },
    ],
    collectBlame: false,
  });

  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.files, []);
  assert.deepEqual(change.plan.blame, ["a.js"]);
});

it("keeps non-Git snapshots quiet even when they have no blame rows", (test) => {
  const { root, state } = fixture(test, false);

  const change = selectIndexChange({
    root,
    extensions: [".js"],
    prev: state(null),
    storedBlame: [],
  });

  assert.equal(change.kind, "quiet");
});

it("fills missing history after a previously non-Git snapshot acquires HEAD", (test) => {
  const { root, git, state } = fixture(test, false);
  const previous = state(null);
  git(["init", "-q"]);
  git(["config", "user.email", "fixture@example.test"]);
  git(["config", "user.name", "Fixture"]);
  git(["add", "."]);
  git(["commit", "-qm", "first Git head"]);

  const change = selectIndexChange({
    root,
    extensions: [".js"],
    prev: previous,
    storedBlame: [],
  });

  assert.equal(change.kind, "delta");

  if (change.kind !== "delta") return;

  assert.deepEqual(change.parse, []);
  assert.deepEqual(change.plan.files, []);
  assert.deepEqual(change.plan.blame, ["a.js", "b.js"]);
});
