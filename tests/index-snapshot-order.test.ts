import assert from "node:assert/strict";
import childProcess, { type ForkOptions } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Piscina from "piscina";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import { parseCatalog } from "../src/code-index/run/storage/index-meta-write.ts";
import type {
  WorkerJob,
  WorkerResult,
} from "../src/code-index/run/parse/worker-protocol.ts";
import {
  countStoredFiles,
  openIndexRead,
  readFactsMap,
  readPublication,
} from "../src/sqlite/store.ts";

it("publishes and reports roots in input order after out-of-order file work and skips quiet stages", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-order-"));
  const previousDirectory = process.cwd();
  const previousJobs = process.env.FILEGRAPH_JOBS;
  const previousTscJobs = process.env.FILEGRAPH_TSC_JOBS;
  const previousLog = process.env.FILEGRAPH_LOG;

  test.after(() => {
    process.chdir(previousDirectory);

    if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previousJobs;

    if (previousTscJobs === undefined) delete process.env.FILEGRAPH_TSC_JOBS;

    else process.env.FILEGRAPH_TSC_JOBS = previousTscJobs;

    if (previousLog === undefined) delete process.env.FILEGRAPH_LOG;

    else process.env.FILEGRAPH_LOG = previousLog;

    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = ["z-provider", "a-consumer", "m-extra", "empty"].map(
    (name) => ({
      name,
      path: path.join(directory, name),
    }),
  );

  const originalInputs = structuredClone(roots);
  const byName = new Map(roots.map((root) => [root.name, root.path]));

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  for (const root of roots) {
    fs.mkdirSync(root.path);

    fs.writeFileSync(
      path.join(root.path, "package.json"),
      JSON.stringify({ name: `@fixture/${root.name}` }),
    );

    fs.writeFileSync(
      path.join(root.path, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["*.ts"],
      }),
    );
  }

  fs.writeFileSync(
    path.join(byName.get("z-provider")!, "index.ts"),
    "export function create() { return new class { precise() { return 7; } }; }",
  );

  fs.writeFileSync(
    path.join(byName.get("a-consumer")!, "index.ts"),
    'import { create } from "@fixture/z-provider";\nexport const result = create().precise();',
  );

  fs.writeFileSync(
    path.join(byName.get("m-extra")!, "index.ts"),
    "export const marker = 42;",
  );

  for (let file = 0; file < 3; file++) {
    fs.writeFileSync(
      path.join(byName.get("a-consumer")!, `file-${file}.ts`),
      `export function extra${file}() { return ${file}; }`,
    );
  }

  const run: Piscina<WorkerJob, WorkerResult>["run"] = Piscina.prototype.run;
  const completionOrder: string[] = [];
  const output: string[] = [];
  const fork = childProcess.fork;
  let forks = 0;
  let parsed = 0;
  let releaseFirst!: () => void;

  const anotherFileCompleted = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  test.mock.method(
    Piscina.prototype,
    "run",
    async function (this: Piscina<WorkerJob, WorkerResult>, task: WorkerJob) {
      parsed += 1;
      const result = await run.call(this, task);

      if (task.repo === "z-provider") await anotherFileCompleted;

      else releaseFirst();

      completionOrder.push(task.repo);

      return result;
    },
  );

  test.mock.method(
    childProcess,
    "fork",
    (
      modulePath: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      assert.ok(
        String(modulePath).endsWith("/resolve/worker.ts"),
        "only semantic file workers may be forked",
      );

      forks += 1;

      return fork(
        modulePath,
        args,
        options,
      );
    },
  );

  syncBuiltinESMExports();

  test.mock.method(
    console,
    "log",
    (line: string) => output.push(line),
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  process.chdir(directory);
  process.env.FILEGRAPH_JOBS = "2";
  process.env.FILEGRAPH_TSC_JOBS = "2";
  process.env.FILEGRAPH_LOG = "text";

  await buildAndWrite(roots, "z-provider");

  assert.equal(parsed, 6);
  assert.notEqual(completionOrder[0], "z-provider");
  assert.ok(completionOrder.includes("z-provider"));
  assert.deepEqual(roots, originalInputs);

  const expectedOrder = roots.map((root) => root.name);

  const phaseOrder = () =>
    output
      .filter((line) => /^phases \S+ parse /.test(line))
      .map((line) => line.split(" ")[1]);

  assert.deepEqual(phaseOrder(), expectedOrder);

  const catalog = parseCatalog(
    JSON.parse(
      fs.readFileSync(
        path.join(directory, ".SymbolTrail/index-roots.json"),
        "utf8",
      ),
    ),
  );

  assert.ok(catalog);

  assert.deepEqual(
    catalog.db[0]?.roots.map((root) => root.name),
    expectedOrder,
  );

  assert.deepEqual(
    catalog.db[0]?.roots.map((root) => root.path),
    roots.map((root) => root.path),
  );

  const database = path.join(
    directory,
    ".SymbolTrail/db/z-provider/index.sqlite",
  );

  const read = () => {
    const db = openIndexRead(database);

    try {
      return {
        names: (
          db.prepare("SELECT name FROM repo ORDER BY rowid").all() as {
            name: string;
          }[]
        ).map((row) => row.name),
        publication: readPublication(db),
        files: countStoredFiles(db),
        facts: Object.fromEntries(
          roots.map((root) => [root.name, readFactsMap(db, root.name)]),
        ),
      };
    }

    finally {
      db.close();
    }
  };

  const published = read();
  assert.deepEqual(published.names, expectedOrder);
  assert.ok(published.publication);
  assert.equal(published.files, 6);

  assert.deepEqual(Object.keys(published.facts["a-consumer"]!), [
    "file-0.ts",
    "file-1.ts",
    "file-2.ts",
    "index.ts",
  ]);

  assert.equal(Object.keys(published.facts["empty"]!).length, 0);
  const provider = published.facts["z-provider"]!["index.ts"]!.facts;
  const consumer = published.facts["a-consumer"]!["index.ts"]!.facts;

  const declaration = provider.find(
    (fact) => fact.role === "decl" && fact.name === "precise",
  );

  const call = consumer.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.ok(declaration?.symbol);
  assert.equal(call?.origin?.repo, "z-provider");
  assert.equal(call?.origin?.file, "index.ts");
  assert.equal(call?.origin?.symbol, declaration.symbol);

  assert.ok(
    published.facts["m-extra"]!["index.ts"]!.facts.some(
      (fact) => fact.role === "decl" && fact.name === "marker",
    ),
  );

  parsed = 0;
  forks = 0;
  output.length = 0;
  completionOrder.length = 0;

  await buildAndWrite(roots, "z-provider");

  assert.equal(
    parsed,
    0,
    "quiet roots must not enqueue parse tasks",
  );

  assert.equal(
    forks,
    0,
    "quiet roots must not start semantic or snapshot processes",
  );

  assert.deepEqual(roots, originalInputs);
  assert.deepEqual(phaseOrder(), expectedOrder);
  const quiet = read();
  assert.deepEqual(quiet.names, published.names);
  assert.equal(quiet.files, published.files);
  assert.deepEqual(quiet.facts, published.facts);
});
