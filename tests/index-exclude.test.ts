import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { readJson, writeJson } from "../src/cli/io.ts";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { indexCatalogPath } from "../src/index-home.ts";
import {
  indexDbPath,
  openIndexRead,
  readFactsMap,
  readOutgoingEdges,
  readStoredRepoState,
} from "../src/sqlite/store.ts";

it("applies root exclusions to a tracked file and restores its edges at the same HEAD", (test) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "index-exclude-"));
  const root = path.join(cwd, "app");
  const dataDir = path.join(cwd, ".SymbolTrail");
  const catalog = indexCatalogPath(cwd, dataDir);

  test.after(() => fs.rmSync(cwd, { recursive: true, force: true }));

  fs.mkdirSync(path.join(root, "generated"), { recursive: true });
  fs.mkdirSync(path.join(root, "generated-extra"));

  fs.writeFileSync(
    path.join(root, "index.ts"),
    'import { read } from "./generated/read"; export const value = read();',
  );

  fs.writeFileSync(
    path.join(root, "generated/read.ts"),
    "export function read() { return 1; }",
  );

  fs.writeFileSync(
    path.join(root, "generated-extra/keep.ts"),
    "export const keep = 1;",
  );

  fs.writeFileSync(path.join(root, "skip.ts"), "export const skip = 1;");

  const exclude = ["generated/", "skip.ts"];

  const full = buildFileGraph(
    root,
    createJavascriptPack(root),
    { exclude },
  );

  assert.deepEqual(Object.keys(full.fileMap).sort(), [
    "generated-extra/keep.ts",
    "index.ts",
  ]);

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      args,
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();

  git("init");
  git("add", ".");

  git(
    "-c",
    "user.name=Index Test",
    "-c",
    "user.email=index@example.test",
    "commit",
    "-m",
    "fixture",
  );

  const head = git("rev-parse", "HEAD");

  function index(explicit: boolean): void {
    execFileSync(
      process.execPath,
      [
        "--import",
        path.resolve("node_modules/tsx/dist/loader.mjs"),
        path.resolve("src/index.ts"),
        ...(explicit ? [root] : []),
      ],
      {
        cwd,
        env: {
          ...process.env,
          SYMBOLTRAIL_HOME: dataDir,
          FILEGRAPH_SET: "app",
        },
        stdio: "pipe",
        timeout: 45_000,
      },
    );
  }

  function setExclusions(paths: string[]): void {
    writeJson(catalog, {
      active: "app",
      db: [
        {
          root: "app",
          roots: [{ name: "app", path: "./app", exclude: paths }],
        },
      ],
    });
  }

  function assertIndexed(included: boolean): void {
    const db = openIndexRead(
      indexDbPath(
        "app",
        cwd,
        dataDir,
      ),
    );

    try {
      const state = readStoredRepoState(db, "app");
      assert.equal(state?.headSha, head);
      assert.ok(state);

      assert.deepEqual(
        Object.keys(state.files).sort(),
        included
          ? [
              "generated-extra/keep.ts",
              "generated/read.ts",
              "index.ts",
              "skip.ts",
            ]
          : ["generated-extra/keep.ts", "index.ts"],
      );

      assert.equal(
        (readOutgoingEdges(db, "app")["index.ts"] ?? []).some(
          (edge) => edge.to === "generated/read.ts",
        ),
        included,
      );

      assert.equal(
        (readFactsMap(db, "app")["index.ts"]?.facts ?? []).some(
          (fact) => fact.origin?.file === "generated/read.ts",
        ),
        included,
      );
    }

    finally {
      db.close();
    }
  }

  index(true);
  assertIndexed(true);

  setExclusions(["./skip.ts", ".\\generated\\", "generated/"]);
  index(true);
  assertIndexed(false);

  assert.deepEqual(readJson(catalog), {
    active: "app",
    db: [{ root: "app", roots: [{ name: "app", path: root, exclude }] }],
  });

  setExclusions([]);
  index(false);
  assertIndexed(true);

  setExclusions(["../skip.ts"]);

  assert.throws(
    () => index(true),
    /exclude entries must be relative paths inside the root/,
  );

  assertIndexed(true);
});
