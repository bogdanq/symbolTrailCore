import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { createJavascriptPack } from "../src/code-index/lang";
import { buildAndWrite } from "../src/code-index/run/pipeline";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
} from "../src/code-index/run/snapshot";
import { openIndex } from "../src/sqlite/store.ts";
import {
  typeRoots,
  trackTypeSessions,
  assertLocalLibraryBindings,
  assertResolvedApplication,
  assertPublishedTiming,
} from "./index-types-fixture.ts";

it("opens TSC once per changed repository after assembling the world", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "index-types-once-"));

  const roots = typeRoots(
    directory,
    "export function foo() { const bar = () => {}; return { bar }; }",
  );

  const db = openIndex(path.join(directory, "index.sqlite"));
  const opened = trackTypeSessions(test, roots);

  try {
    const works = [];

    for (const root of roots) {
      works.push(
        structuredClone(
          await buildSnapshotWork({
            ...root,
            deferTypes: true,
          }),
        ),
      );
    }

    assert.equal(
      opened.size,
      0,
      "workers must defer TSC to the world pass",
    );

    const events: string[] = [];

    stampCrossRepoOnWorks(
      works,
      roots.map((root) => createJavascriptPack(root.path)),
      undefined,
      db,
      (repo, phase) => events.push(`${repo}:${phase}`),
    );

    assert.equal(opened.get("app"), 1);
    assert.equal(opened.get("lib"), 1);

    assert.deepEqual(events, ["lib:start", "lib:end", "app:start", "app:end"]);

    const library = works.find((work) => work.name === "lib");

    assert.ok(library);

    assertLocalLibraryBindings(library.factsMap);

    const application = works.find((work) => work.name === "app");

    assert.ok(application);
    assertResolvedApplication(application);
  }

  finally {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it("publishes a file-queued world with one visible TSC pass and total elapsed time", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "index-total-time-"));

  const roots = typeRoots(
    directory,
    "export function foo() { return { bar() {} }; }",
  );

  const previousDirectory = process.cwd();
  const output: string[] = [];
  const progress: string[] = [];

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  test.mock.method(
    console,
    "log",
    (line: string) => output.push(line),
  );

  test.mock.method(
    process.stderr,
    "write",
    (line: string) => {
      progress.push(line);

      return true;
    },
  );

  try {
    process.chdir(directory);

    const started = performance.now();

    await buildAndWrite(
      roots,
      "lib",
      { writeCatalog: false },
    );

    const elapsed = performance.now() - started;

    assertPublishedTiming(
      output,
      progress,
      elapsed,
    );
  }

  finally {
    process.chdir(previousDirectory);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
