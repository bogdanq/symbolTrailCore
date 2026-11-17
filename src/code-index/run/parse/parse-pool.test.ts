import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import type { Worker } from "node:worker_threads";
import Piscina from "piscina";
import { createJavascriptPack } from "../../lang/index.ts";
import {
  buildRepoIndex,
  buildRepoIndexAsync,
  type RootInput,
} from "../../file-graph/repo/index.ts";
import {
  openIndex,
  readStoredRepoState,
  writeRepo,
} from "../../../sqlite/store.ts";
import { parseFiles, parseFilesSync, parseFilesInPool } from "./parse-pool.ts";
import { PARSE_CACHE_VERSION } from "./cache.ts";
import type { ParseInput } from "./parse-file.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";

type ParsePool = Piscina<WorkerJob, WorkerResult>;

function fixture(test: TestContext): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parse-pool-"));
  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "2";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  return directory;
}

function observePool(test: TestContext): {
  pools: Set<ParsePool>;
  tasks: WorkerJob[];
  workers: Set<Worker>;
} {
  const run: ParsePool["run"] = Piscina.prototype.run;
  const pools = new Set<ParsePool>();
  const tasks: WorkerJob[] = [];
  const workers = new Set<Worker>();

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: ParsePool, task: WorkerJob) {
      pools.add(this);
      tasks.push(task);

      for (const worker of this.threads) workers.add(worker);

      return run.call(this, task);
    },
  );

  return { pools, tasks, workers };
}

it("parses a small mixed-language list in a bounded pool with global progress", async (test) => {
  const directory = fixture(test);

  const sources = [
    ["js", 'import { foo } from "./other.js"; export const bar = foo();'],
    ["ts", "export interface Foo { bar(): void; } export const foo = 1;"],
    ["tsx", "export const View = () => <div>value</div>;"],
    ["cjs", 'const foo = require("./other.cjs"); module.exports = foo;'],
  ] as const;

  const files: ParseInput[] = sources.map(([extension, code], index) => {
    const id = `file-${index}.${extension}`;
    const absPath = path.join(directory, id);
    fs.writeFileSync(absPath, code);

    return { id, absPath };
  });

  files.push({ id: "missing.ts", absPath: path.join(directory, "missing.ts") });
  const expected = parseFilesSync(files);
  const observed = observePool(test);
  const ticks: number[] = [];

  const actual = await parseFiles(files, (done, total) => {
    assert.equal(total, files.length);
    ticks.push(done);
  });

  assert.deepEqual(actual, expected);
  assert.equal(actual.get("missing.ts")?.contentHash, undefined);
  assert.equal(observed.pools.size, 1);
  assert.equal(observed.tasks.length, files.length);
  assert.equal(observed.workers.size, 2);
  assert.deepEqual(ticks, [1, 2, 3, 4, 5]);

  for (const worker of observed.workers) assert.equal(worker.threadId, -1);
});

for (const extension of ["js", "ts"]) {
  it(`shares one pool across repositories with identical file ids (${extension})`, async (test) => {
    const directory = fixture(test);
    const roots: RootInput[] = [];

    for (const [name, code] of [
      ["lib", "export function fromLib() { return 1; }"],
      [
        "app",
        'import { fromLib } from "@fixture/lib"; export const result = fromLib();',
      ],
    ]) {
      const root = path.join(directory, name!);
      fs.mkdirSync(root);

      fs.writeFileSync(
        path.join(root, "package.json"),
        JSON.stringify({ name: `@fixture/${name}` }),
      );

      fs.writeFileSync(path.join(root, `index.${extension}`), code!);
      roots.push({ name, path: root });
    }

    const expected = buildRepoIndex(roots, createJavascriptPack);
    const observed = observePool(test);
    const ticks: number[] = [];
    const spans = new Map<string, number>();

    const actual = await buildRepoIndexAsync(
      roots,
      createJavascriptPack,
      (done, total) => {
        assert.equal(total, 2);
        ticks.push(done);
      },
      {
        parseFiles: parseFilesInPool,
        onParseSpan: (repo, ms) => spans.set(repo, ms),
      },
    );

    assert.deepEqual(actual, expected);
    assert.equal(observed.pools.size, 1);
    assert.equal(observed.workers.size, 2);

    assert.deepEqual(
      observed.tasks.map((task) => [task.repo, task.fileId]),
      [
        ["lib", `index.${extension}`],
        ["app", `index.${extension}`],
      ],
    );

    assert.equal(actual.parsed.lib?.size, 1);
    assert.equal(actual.parsed.app?.size, 1);

    assert.deepEqual(
      actual.meta.roots.find((root) => root.name === "app")?.out,
      [{ to: "lib", kind: "import", n: 1 }],
    );

    assert.notEqual(
      actual.parsed.lib?.get(`index.${extension}`)?.contentHash,
      actual.parsed.app?.get(`index.${extension}`)?.contentHash,
    );

    assert.equal(spans.size, 2);
    assert.deepEqual(ticks, [0, 1, 2]);
  });
}

it("keeps cached files out of the global queue and reuses their import drafts", async (test) => {
  const directory = fixture(test);
  const root = path.join(directory, "repo");
  fs.mkdirSync(root);

  fs.writeFileSync(
    path.join(root, "entry.ts"),
    'export { value } from "./value";',
  );

  fs.writeFileSync(path.join(root, "value.ts"), "export const value = 1;");
  const roots = [{ name: "repo", path: root }];
  const initial = await buildRepoIndexAsync(roots, createJavascriptPack);
  const snapshot = initial.snapshots[0]!;
  const dbPath = path.join(directory, "index.sqlite");
  const db = openIndex(dbPath);

  try {
    writeRepo(
      db,
      snapshot.name,
      {
        fileMap: snapshot.fileMap,
        syntax: Object.fromEntries(snapshot.context?.parsed ?? []),
        factsMap: {},
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: new Date().toISOString() },
    );
  }

  finally {
    db.close();
  }

  const observed = observePool(test);

  const unchanged = await buildRepoIndexAsync(
    roots,
    createJavascriptPack,
    undefined,
    { dbPath, parseFiles: parseFilesInPool },
  );

  assert.equal(observed.tasks.length, 0);
  assert.equal(unchanged.parsed.repo?.size, 0);
  assert.equal(unchanged.quiet.repo, true);
  fs.writeFileSync(path.join(root, "value.ts"), "export const value = 200;");

  const updated = await buildRepoIndexAsync(
    roots,
    createJavascriptPack,
    undefined,
    { dbPath, parseFiles: parseFilesInPool },
  );

  assert.deepEqual(
    observed.tasks.map((task) => task.fileId),
    ["value.ts"],
  );

  assert.deepEqual([...updated.parsed.repo!.keys()], ["value.ts"]);

  assert.equal(
    updated.snapshots[0]?.fileMap["entry.ts"]?.exports.value?.file,
    "value.ts",
  );
});

it("recovers missing syntax in the parse stage when Git falls back to a content-hash walk", async (test) => {
  const directory = fixture(test);
  const root = path.join(directory, "repo");
  fs.mkdirSync(root);

  fs.writeFileSync(
    path.join(root, "entry.ts"),
    'import { value } from "./value"; export const current = value; export { value } from "./value";',
  );

  fs.writeFileSync(path.join(root, "value.ts"), "export const value = 1;");

  const git = (args: string[]) =>
    execFileSync(
      "git",
      args,
      { cwd: root, stdio: "ignore" },
    );

  git(["init", "-q"]);
  git(["config", "user.name", "Parse Fixture"]);
  git(["config", "user.email", "parse@example.test"]);
  git(["add", "."]);
  git(["commit", "-qm", "initial"]);
  const roots = [{ name: "repo", path: root }];
  const initial = await buildRepoIndexAsync(roots, createJavascriptPack);
  const snapshot = initial.snapshots[0]!;
  const dbPath = path.join(directory, "index.sqlite");
  const db = openIndex(dbPath);

  try {
    writeRepo(
      db,
      snapshot.name,
      {
        fileMap: snapshot.fileMap,
        syntax: Object.fromEntries(snapshot.context?.parsed ?? []),
        factsMap: {},
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: new Date().toISOString() },
    );

    db.prepare("DELETE FROM file_parse WHERE repo = ? AND file = ?").run(
      "repo",
      "entry.ts",
    );

    const stored = readStoredRepoState(db, "repo");
    assert.ok(stored?.headSha);
    assert.deepEqual(stored.parseMissing, ["entry.ts"]);
  }

  finally {
    db.close();
  }

  fs.rmSync(path.join(root, ".git"), { recursive: true, force: true });
  const observed = observePool(test);
  const ticks: number[] = [];

  const recovered = await buildRepoIndexAsync(
    roots,
    createJavascriptPack,
    (done) => ticks.push(done),
    { dbPath, parseFiles: parseFilesInPool },
  );

  assert.deepEqual(
    observed.tasks.map((task) => task.fileId),
    ["entry.ts"],
  );

  assert.deepEqual(ticks, [0, 1]);
  assert.deepEqual(recovered.snapshots[0]?.fileMap, snapshot.fileMap);
  assert.equal(recovered.parsed.repo?.size, 1);
  assert.equal(recovered.quiet.repo, false);
});

it("rebuilds merged import name positions after a parse cache version change", async (test) => {
  const directory = fixture(test);
  const root = path.join(directory, "repo");

  fs.mkdirSync(root);

  fs.writeFileSync(
    path.join(root, "entry.ts"),
    'import { first } from "./target";\nimport { second } from "./target";\n',
  );

  fs.writeFileSync(
    path.join(root, "target.ts"),
    "export const first = 1;\nexport const second = 2;\n",
  );

  const roots = [{ name: "repo", path: root }];
  const initial = await buildRepoIndexAsync(roots, createJavascriptPack);
  const snapshot = initial.snapshots[0]!;
  const dbPath = path.join(directory, "index.sqlite");
  const db = openIndex(dbPath);

  try {
    writeRepo(
      db,
      "repo",
      {
        fileMap: snapshot.fileMap,
        syntax: Object.fromEntries(snapshot.context?.parsed ?? []),
        factsMap: {},
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: "import-lines" },
    );

    db.prepare("UPDATE file_parse SET version = ? WHERE repo = ?").run(
      PARSE_CACHE_VERSION - 1,
      "repo",
    );

    db.prepare("UPDATE edge_specifier SET line = NULL").run();

    assert.deepEqual(readStoredRepoState(db, "repo")!.parseMissing, [
      "entry.ts",
      "target.ts",
    ]);
  }

  finally {
    db.close();
  }

  const observed = observePool(test);

  const updated = await buildRepoIndexAsync(
    roots,
    createJavascriptPack,
    undefined,
    { dbPath, parseFiles: parseFilesInPool },
  );

  assert.equal(updated.quiet.repo, false);

  assert.deepEqual(observed.tasks.map((task) => task.fileId).sort(), [
    "entry.ts",
    "target.ts",
  ]);

  assert.deepEqual(updated.snapshots[0]!.fileMap["entry.ts"]!.out, [
    {
      to: "target.ts",
      kind: "import",
      specifiers: ["first", "second"],
      line: 1,
      nameLine: { second: 2 },
    },
  ]);
});

it("propagates a pool failure and terminates every worker without a synchronous retry", async (test) => {
  const directory = fixture(test);
  const absPath = path.join(directory, "file.ts");
  fs.writeFileSync(absPath, "export const value = 1;");
  const workers = new Set<Worker>();
  const failure = new Error("parse worker failed");

  test.mock.method(
    Piscina.prototype,
    "run",
    function (this: ParsePool) {
      for (const worker of this.threads) workers.add(worker);

      return Promise.reject(failure);
    },
  );

  await assert.rejects(parseFiles([{ id: "file.ts", absPath }]), failure);
  assert.equal(workers.size, 1);

  for (const worker of workers) assert.equal(worker.threadId, -1);
});

it("does not start workers for an empty parse stage", async (test) => {
  fixture(test);
  const observed = observePool(test);
  const actual = await parseFiles([]);
  assert.equal(actual.size, 0);
  assert.equal(observed.pools.size, 0);
});

it("reports parse pool timings only when profiling is explicitly enabled", async (test) => {
  const directory = fixture(test);
  const previous = process.env.FILEGRAPH_PROFILE;

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_PROFILE;

    else process.env.FILEGRAPH_PROFILE = previous;
  });

  const files = ["a.ts", "b.ts"].map((id) => {
    const absPath = path.join(directory, id);
    fs.writeFileSync(absPath, "export const value = 1;");

    return { id, absPath };
  });

  const output: string[] = [];

  test.mock.method(
    console,
    "log",
    (line: string) => output.push(line),
  );

  process.env.FILEGRAPH_PROFILE = "0";
  await parseFiles(files);
  assert.equal(output.length, 0);
  process.env.FILEGRAPH_PROFILE = "1";
  await parseFiles(files);
  assert.equal(output.length, 1);
  assert.ok(output[0]?.startsWith("profile parse "));
  const value: unknown = JSON.parse(output[0]!.slice("profile parse ".length));
  assert.ok(value && typeof value === "object");
  const record = value as Record<string, unknown>;
  assert.equal(record.workers, 2);
  assert.equal(record.jobs, files.length);
  assert.equal(record.completed, files.length);

  const duration = (key: string): number => {
    const number = record[key];

    assert.ok(
      typeof number === "number" && Number.isFinite(number) && number >= 0,
    );

    return number;
  };

  assert.ok(duration("firstSubmitMs") <= duration("firstResultMs"));
  assert.ok(duration("firstResultMs") <= duration("resultsMs"));
  assert.ok(duration("resultsMs") <= duration("wallMs"));
  assert.ok(duration("destroyMs") <= duration("wallMs"));
  assert.ok(duration("taskMs") > 0);
  assert.equal("facts" in record, false);
});
