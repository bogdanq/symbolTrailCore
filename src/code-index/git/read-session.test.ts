import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { it, type TestContext } from "node:test";
import { listGitFiles, listGitPaths, type GitPaths } from "./git-changes.ts";
import {
  readGitAncestors,
  readGitHead,
  withGitReadSession,
} from "./read-session.ts";

const extensions = [".js", ".ts"];

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    args,
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  ).trim();
}

function initialize(cwd: string): void {
  fs.mkdirSync(cwd, { recursive: true });

  git(
    cwd,
    "init",
    "-q",
  );

  git(
    cwd,
    "config",
    "user.name",
    "Session Test",
  );

  git(
    cwd,
    "config",
    "user.email",
    "session@example.test",
  );
}

function commit(cwd: string, message: string): string {
  git(
    cwd,
    "add",
    ".",
  );

  git(
    cwd,
    "commit",
    "-qm",
    message,
  );

  return git(
    cwd,
    "rev-parse",
    "HEAD",
  );
}

function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "git-session-"));
  const root = path.join(directory, "repository");
  initialize(root);

  for (const folder of ["a", "b", "c"]) {
    fs.mkdirSync(path.join(root, folder));

    fs.writeFileSync(
      path.join(
        root,
        folder,
        "file.js",
      ),
      "export const foo = 1;\n",
    );
  }

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "move.js",
    ),
    "export const move = 1;\n",
  );

  fs.writeFileSync(path.join(root, ".gitignore"), "ignored.js\n");
  const head = commit(root, "initial");
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  return { directory, root, head };
}

function normalized(result: GitPaths) {
  if (!result.ok) return result;

  const { list } = result;

  return {
    head: list.head,
    touch: [...list.touch].sort(),
    gone: [...list.gone].sort(),
    commitDiff: [...list.commitDiff].sort(),
    present: [...list.present].sort(),
  };
}

it("shares seven Git reads between sibling roots while preserving their relative ids", async (test) => {
  const { directory, root, head } = fixture(test);
  const previousTrace = process.env.GIT_TRACE2_EVENT;
  const trace = path.join(directory, "trace.jsonl");
  process.env.GIT_TRACE2_EVENT = trace;

  test.after(() => {
    if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;

    else process.env.GIT_TRACE2_EVENT = previousTrace;
  });

  await withGitReadSession(async () => {
    for (const folder of ["a", "b", "c"]) {
      const cwd = path.join(root, folder);

      const result = listGitPaths(
        cwd,
        head,
        extensions,
      );

      assert.equal(result.ok, true);
      assert.equal(readGitHead(cwd), head);
      assert.ok(readGitAncestors(cwd)?.has(head));
      assert.ok(listGitFiles(cwd, extensions)?.includes("file.js"));
      await Promise.resolve();
    }
  });

  const events = fs.readFileSync(trace, "utf8").trim().split("\n");

  const starts = events
    .map((line) => JSON.parse(line) as { event: string })
    .filter((event) => event.event === "start");

  assert.equal(
    starts.length,
    7,
    "one worktree must not repeat reads for each index root",
  );
});

it("matches standalone selection for staged, dirty, untracked and cross-root moves", (test) => {
  const { root, head } = fixture(test);

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "file.js",
    ),
    "export const foo = 2;\n",
  );

  git(
    root,
    "add",
    "a/file.js",
  );

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "file.js",
    ),
    "export const foo = 3;\n",
  );

  git(
    root,
    "mv",
    "a/move.js",
    "b/renamed.js",
  );

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "new.js",
    ),
    "export const fresh = 1;\n",
  );

  fs.writeFileSync(
    path.join(
      root,
      "b",
      "ignored.js",
    ),
    "ignored\n",
  );

  const roots = [root, path.join(root, "a"), path.join(root, "b")];

  const expected = roots.map((cwd) =>
    normalized(
      listGitPaths(
        cwd,
        head,
        extensions,
      ),
    ),
  );

  const files = roots.map((cwd) => listGitFiles(cwd, extensions));

  withGitReadSession(() => {
    assert.deepEqual(
      roots.map((cwd) =>
        normalized(
          listGitPaths(
            cwd,
            head,
            extensions,
          ),
        ),
      ),
      expected,
    );

    assert.deepEqual(
      roots.map((cwd) => listGitFiles(cwd, extensions)),
      files,
    );
  });

  const next = commit(root, "move and update");

  const committed = roots.map((cwd) =>
    normalized(
      listGitPaths(
        cwd,
        head,
        extensions,
      ),
    ),
  );

  withGitReadSession(() => {
    assert.equal(readGitHead(root), next);

    assert.deepEqual(
      roots.map((cwd) =>
        normalized(
          listGitPaths(
            cwd,
            head,
            extensions,
          ),
        ),
      ),
      committed,
    );

    assert.deepEqual(
      listGitPaths(
        root,
        "f".repeat(40),
        extensions,
      ),
      { ok: false, reason: "git diff failed" },
    );
  });
});

it("does not reuse snapshots between builds, nested scopes or concurrent async scopes", async (test) => {
  const { root, head } = fixture(test);
  let release!: () => void;

  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });

  const first = withGitReadSession(async () => {
    assert.equal(readGitHead(root), head);
    await wait;
    const outer = readGitHead(root);

    const nested = withGitReadSession(() => readGitHead(root));

    assert.equal(readGitHead(root), head);

    return { outer, nested };
  });

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "file.js",
    ),
    "export const foo = 5;\n",
  );

  const next = commit(root, "next");

  const second = withGitReadSession(async () => {
    await Promise.resolve();

    return readGitHead(root);
  });

  release();

  assert.deepEqual(await first, { outer: head, nested: next });
  assert.equal(await second, next);

  assert.equal(
    withGitReadSession(() => readGitHead(root)),
    next,
  );

  assert.equal(readGitHead(root), next);
});

it("keeps nested repositories and linked worktrees separate", (test) => {
  const { directory, root, head } = fixture(test);

  const nested = path.join(
    root,
    "a",
    "nested",
  );

  initialize(nested);

  fs.writeFileSync(
    path.join(nested, "inside.ts"),
    "export const nested = true;\n",
  );

  const nestedHead = commit(nested, "nested");
  const linked = path.join(directory, "linked");

  git(
    root,
    "worktree",
    "add",
    "--detach",
    linked,
    head,
  );

  fs.writeFileSync(
    path.join(
      linked,
      "a",
      "file.js",
    ),
    "export const foo = 6;\n",
  );

  const linkedHead = commit(linked, "linked");

  const linkedSelection = normalized(
    listGitPaths(
      path.join(linked, "a"),
      head,
      extensions,
    ),
  );

  withGitReadSession(() => {
    assert.equal(readGitHead(path.join(root, "a")), head);
    assert.equal(readGitHead(nested), nestedHead);
    assert.equal(readGitHead(path.join(linked, "a")), linkedHead);
    assert.deepEqual(listGitFiles(nested, extensions), ["inside.ts"]);
    assert.equal(fs.statSync(path.join(linked, ".git")).isFile(), true);

    assert.deepEqual(
      normalized(
        listGitPaths(
          path.join(linked, "a"),
          head,
          extensions,
        ),
      ),
      linkedSelection,
    );
  });
});

it("retains environment override behavior and unavailable history semantics", (test) => {
  const { directory, root, head } = fixture(test);
  const previousDir = process.env.GIT_DIR;
  const previousTree = process.env.GIT_WORK_TREE;
  process.env.GIT_DIR = path.join(root, ".git");
  process.env.GIT_WORK_TREE = root;

  test.after(() => {
    if (previousDir === undefined) delete process.env.GIT_DIR;

    else process.env.GIT_DIR = previousDir;

    if (previousTree === undefined) delete process.env.GIT_WORK_TREE;

    else process.env.GIT_WORK_TREE = previousTree;
  });

  const expected = listGitPaths(
    directory,
    head,
    extensions,
  );

  withGitReadSession(() =>
    assert.deepEqual(
      listGitPaths(
        directory,
        head,
        extensions,
      ),
      expected,
    ),
  );

  delete process.env.GIT_DIR;
  delete process.env.GIT_WORK_TREE;

  fs.writeFileSync(
    path.join(
      root,
      "a",
      "file.js",
    ),
    "export const foo = 7;\n",
  );

  git(
    root,
    "add",
    ".",
  );

  git(
    root,
    "commit",
    "--amend",
    "-qm",
    "replacement",
  );

  withGitReadSession(() => {
    assert.equal(readGitAncestors(root)?.has(head), false);
    assert.equal(readGitAncestors(directory), null);

    assert.deepEqual(
      listGitPaths(
        root,
        "e".repeat(40),
        extensions,
      ),
      { ok: false, reason: "git diff failed" },
    );
  });
});
