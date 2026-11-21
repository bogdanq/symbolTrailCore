import assert from "node:assert/strict";
import childProcess, {
  execFileSync,
  type ForkOptions,
} from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import { API } from "../src/code-index/ts-runtime/sync.ts";
import { openIndexRead, readFactsMap } from "../src/sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  it(`reuses unchanged sibling roots without resolver workers (${extension})`, async (test) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-parent-"));
    const previousDirectory = process.cwd();
    const previousJobs = process.env.FILEGRAPH_JOBS;
    const previousTrace = process.env.GIT_TRACE2_EVENT;
    const trace = path.join(directory, "trace.jsonl");
    const parameter = extension === "ts" ? "service: Service" : "service";

    const source = (name: string, result: number) =>
      `export class Service { execute() { return ${result}; } }
/** @param {Service} service */
export function ${name}(${parameter}) { return service.execute(); }\n`;

    const roots = Array.from({ length: 12 }, (_, index) => ({
      name: `repo${index}`,
      path: path.join(directory, `repo${index}`),
    }));

    const git = (args: string[]) =>
      execFileSync(
        "git",
        args,
        {
          cwd: directory,
          encoding: "utf8",
          env: { ...process.env, GIT_TRACE2_EVENT: "" },
          stdio: ["ignore", "pipe", "pipe"],
        },
      ).trim();

    fs.symlinkSync(
      path.join(previousDirectory, "node_modules"),
      path.join(directory, "node_modules"),
      "dir",
    );

    fs.writeFileSync(
      path.join(directory, ".gitignore"),
      "node_modules\n.SymbolTrail\ntrace.jsonl\n",
    );

    for (const root of roots) {
      fs.mkdirSync(root.path);

      for (let file = 0; file < 4; file++) {
        fs.writeFileSync(
          path.join(root.path, `file${file}.${extension}`),
          source("value", 0),
        );
      }
    }

    git(["init", "-q"]);
    git(["config", "user.email", "fixture@example.test"]);
    git(["config", "user.name", "Fixture"]);
    git(["add", "."]);
    git(["commit", "-qm", "initial"]);
    const fork = childProcess.fork;
    const updateSnapshot = API.prototype.updateSnapshot;
    let forks = 0;
    let programs = 0;

    test.mock.method(
      API.prototype,
      "updateSnapshot",
      function (this: API, ...args: Parameters<API["updateSnapshot"]>) {
        const snapshot = updateSnapshot.apply(this, args);
        programs += snapshot.getProjects().length;

        return snapshot;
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
      () => {},
    );

    test.mock.method(
      process.stderr,
      "write",
      () => true,
    );

    const build = () =>
      buildAndWrite(
        roots,
        "siblings",
        { writeCatalog: false },
      );

    const database = path.join(
      directory,
      ".SymbolTrail/db/siblings/index.sqlite",
    );

    const read = () => {
      const db = openIndexRead(database);

      try {
        return roots.map((root) => readFactsMap(db, root.name));
      }

      finally {
        db.close();
      }
    };

    try {
      process.chdir(directory);
      process.env.FILEGRAPH_JOBS = "2";
      await build();
      const initial = read();
      forks = 0;
      programs = 0;
      fs.writeFileSync(trace, "");
      process.env.GIT_TRACE2_EVENT = trace;
      await build();
      delete process.env.GIT_TRACE2_EVENT;

      assert.equal(
        forks,
        0,
        "unchanged roots must not start child processes",
      );

      assert.deepEqual(read(), initial);

      assert.equal(
        programs,
        0,
        "unchanged roots must not construct a compiler Program",
      );

      const commands = fs
        .readFileSync(trace, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { event: string })
        .filter((row) => row.event === "start");

      assert.ok(
        commands.length <= 10,
        `shared Git state must be read once: ${commands.length}`,
      );

      git(["commit", "--allow-empty", "-qm", "empty"]);
      const head = git(["rev-parse", "HEAD"]);
      await build();

      assert.equal(
        forks,
        0,
        "empty commits do not require snapshot processes",
      );

      assert.deepEqual(read(), initial);

      assert.equal(
        programs,
        0,
        "an empty commit must not construct a compiler Program",
      );

      const db = openIndexRead(database);

      try {
        const rows = db.prepare("SELECT head_sha FROM repo").all() as {
          head_sha: string;
        }[];

        assert.equal(rows.length, roots.length);
        assert.ok(rows.every((row) => row.head_sha === head));
      }

      finally {
        db.close();
      }

      fs.writeFileSync(
        path.join(roots[0]!.path, `file0.${extension}`),
        source("changed", 1),
      );

      await build();

      assert.equal(
        forks,
        0,
        "one changed root uses its semantic owner in the parent process",
      );

      assert.equal(
        programs,
        1,
        "the changed root must run its compiler Program",
      );

      const updated = read();

      assert.ok(
        updated[0]![`file0.${extension}`]!.facts.some(
          (fact) => fact.name === "changed",
        ),
      );

      assert.deepEqual(updated.slice(1), initial.slice(1));

      const changedFacts = updated[0]![`file0.${extension}`]!.facts;

      const changedMethod = changedFacts.find(
        (fact) => fact.role === "decl" && fact.name === "execute",
      );

      const changedCall = changedFacts.find(
        (fact) => fact.role === "call" && fact.name === "execute",
      );

      assert.ok(changedMethod?.symbol);
      assert.equal(changedCall?.origin?.symbol, changedMethod.symbol);
      assert.equal(changedCall?.originResolution?.source, "typescript");

      forks = 0;
      programs = 0;
      await build();

      assert.equal(
        forks,
        0,
        "unchanged dirty content must not restart a process",
      );

      assert.equal(programs, 0);

      fs.writeFileSync(
        path.join(roots[0]!.path, `untracked.${extension}`),
        `import { Service } from "./file0";
export const untracked = 2;
/** @param {Service} service */
export function invoke(${parameter}) { return service.execute(); }\n`,
      );

      await build();

      assert.equal(
        forks,
        0,
        "one dirty root keeps its inline semantic owner",
      );

      assert.equal(
        programs,
        1,
        "the new source must receive semantic analysis",
      );

      const withUntracked = read();
      forks = 0;
      programs = 0;
      await build();

      assert.equal(
        forks,
        0,
        "unchanged untracked content must not restart a process",
      );

      assert.deepEqual(read(), withUntracked);
      assert.equal(programs, 0);
    }

    finally {
      process.chdir(previousDirectory);

      if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

      else process.env.FILEGRAPH_JOBS = previousJobs;

      if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;

      else process.env.GIT_TRACE2_EVENT = previousTrace;

      test.mock.restoreAll();
      syncBuiltinESMExports();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
