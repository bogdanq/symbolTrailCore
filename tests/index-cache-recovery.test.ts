import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Piscina from "piscina";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import type {
  WorkerJob,
  WorkerResult,
} from "../src/code-index/run/parse/worker-protocol.ts";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  readParsedFiles,
  readRepo,
} from "../src/sqlite/store.ts";

it("persists recovered syntax after Git fallback and keeps the next build quiet", async (test) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "index-cache-recovery-"),
  );

  const previousDirectory = process.cwd();
  const previousJobs = process.env.FILEGRAPH_JOBS;
  const previousTscJobs = process.env.FILEGRAPH_TSC_JOBS;
  const root = path.join(directory, "app");

  test.after(() => {
    process.chdir(previousDirectory);

    if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previousJobs;

    if (previousTscJobs === undefined) delete process.env.FILEGRAPH_TSC_JOBS;

    else process.env.FILEGRAPH_TSC_JOBS = previousTscJobs;

    test.mock.restoreAll();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  fs.mkdirSync(root);

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  fs.writeFileSync(
    path.join(root, "a.ts"),
    'import { target } from "./b"; export const result = target();',
  );

  fs.writeFileSync(
    path.join(root, "b.ts"),
    "export function target() { return 1; }",
  );

  const git = (args: string[]) =>
    execFileSync(
      "git",
      args,
      { cwd: root, stdio: "ignore" },
    );

  git(["init", "-q"]);
  git(["config", "user.name", "Cache Fixture"]);
  git(["config", "user.email", "cache@example.test"]);
  git(["add", "."]);
  git(["commit", "-qm", "initial"]);

  const run: Piscina<WorkerJob, WorkerResult>["run"] = Piscina.prototype.run;
  const parsed: string[] = [];

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: Piscina<WorkerJob, WorkerResult>, task: WorkerJob) {
      parsed.push(task.fileId);

      return run.call(this, task);
    },
  );

  test.mock.method(
    console,
    "log",
    () => {},
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  process.chdir(directory);
  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_TSC_JOBS = "2";
  const roots = [{ name: "app", path: root }];
  const database = path.join(directory, ".SymbolTrail/db/app/index.sqlite");

  const read = () => {
    const db = openIndexRead(database);

    try {
      return {
        syntax: readParsedFiles(db, "app"),
        facts: readFactsMap(db, "app"),
        fileMap: readRepo(db, "app")!.fileMap,
      };
    }

    finally {
      db.close();
    }
  };

  const build = () =>
    buildAndWrite(
      roots,
      "app",
      { writeCatalog: false },
    );

  await build();
  const initial = read();
  assert.equal(initial.syntax.size, 2);
  assert.equal(parsed.length, 2);
  const db = openIndex(database);

  try {
    db.prepare("DELETE FROM file_parse WHERE repo = ? AND file = ?").run(
      "app",
      "a.ts",
    );

    assert.equal(readParsedFiles(db, "app").size, 1);
  }

  finally {
    db.close();
  }

  fs.rmSync(path.join(root, ".git"), { recursive: true, force: true });
  parsed.length = 0;
  await build();
  const recovered = read();
  assert.deepEqual(parsed, ["a.ts"]);

  assert.equal(
    recovered.syntax.size,
    2,
    "the repaired parse row must be persisted even when its content hash is unchanged",
  );

  assert.deepEqual(recovered.syntax, initial.syntax);

  assert.deepEqual(
    recovered.fileMap["a.ts"]!.out,
    initial.fileMap["a.ts"]!.out,
  );

  assert.ok(
    recovered.fileMap["a.ts"]!.out.some(
      (edge) => edge.to === "b.ts" && edge.kind === "import",
    ),
  );

  const declaration = recovered.facts["b.ts"]!.facts.find(
    (fact) => fact.role === "decl" && fact.name === "target",
  );

  const call = recovered.facts["a.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "target",
  );

  assert.ok(declaration?.symbol);
  assert.equal(call?.origin?.file, "b.ts");
  assert.equal(call?.origin?.symbol, declaration.symbol);
  assert.equal(call?.origin?.repo, undefined);

  parsed.length = 0;
  await build();
  const quiet = read();

  assert.equal(
    parsed.length,
    0,
    "the recovered cache must prevent parsing on the next build",
  );

  assert.deepEqual(quiet.syntax, recovered.syntax);
  assert.deepEqual(quiet.facts, recovered.facts);
  assert.deepEqual(quiet.fileMap, recovered.fileMap);
});
