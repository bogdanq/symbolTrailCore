import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { openIndexRead } from "../src/sqlite/store.ts";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { buildFactsMap } from "../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { installPipelineBarrier } from "./helpers/pipeline-barrier.ts";

const project = path.resolve(".");
const loader = path.join(project, "node_modules/tsx/dist/loader.mjs");

type Root = { name: string; path: string };

type WatchFixture = {
  roots: Root[];
  host: string;
  hold: string;
  alias: (target: string) => void;
  configure: (roots: Root[]) => void;
  count: (text: string) => number;
  until: (check: () => boolean, description: string) => Promise<void>;
  query: (sql: string) => unknown[];
  output: () => string;
};

async function fixture(
  rootCount: number,
  inspect: (fixture: WatchFixture) => Promise<void>,
  extension: "js" | "ts" = "js",
) {
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "symboltrail-watch-audit-"),
  );

  const host = path.join(temporary, "host");

  const roots = Array.from({ length: rootCount }, (_, index) => ({
    name: `repo${index}`,
    path: path.join(temporary, `repo${index}`),
  }));

  const catalog = path.join(host, ".SymbolTrail/index-roots.json");
  const dbPath = path.join(host, ".SymbolTrail/db/repo0/index.sqlite");
  const hold = path.join(host, ".SymbolTrail/audit-hold");

  fs.cpSync(
    path.join(project, "src"),
    path.join(host, "src"),
    {
      recursive: true,
      filter: (source) => !/\.(test|spec)\.[cm]?[jt]sx?$/.test(source),
    },
  );

  fs.symlinkSync(
    path.join(project, "node_modules"),
    path.join(host, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.writeFileSync(path.join(host, "package.json"), '{"type":"module"}');
  fs.mkdirSync(path.dirname(catalog), { recursive: true });

  const configure = (selected: Root[]) =>
    fs.writeFileSync(
      catalog,
      JSON.stringify({
        active: "repo0",
        db: [{ root: "repo0", roots: selected }],
      }),
    );

  configure(roots);

  for (const root of roots) {
    fs.mkdirSync(root.path);

    for (let i = 0; i < (rootCount > 1 ? 35 : 0); i++) {
      fs.writeFileSync(
        path.join(root.path, `stable-${i}.js`),
        `export const stable = ${i};\n`,
      );
    }
  }

  const root = roots[0]!.path;

  fs.writeFileSync(
    path.join(root, `a.${extension}`),
    "export function foo() { return 1; }\n",
  );

  fs.writeFileSync(
    path.join(root, `x.${extension}`),
    "export function foo() { return 2; }\n",
  );

  fs.writeFileSync(
    path.join(root, `use.${extension}`),
    "import { foo } from '@target';\nexport function use() { return foo(); }\n",
  );

  const alias = (target: string) =>
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@target": [`./${target}`] },
        },
      }),
    );

  alias(`a.${extension}`);

  installPipelineBarrier(
    host,
    hold,
    "[audit] before commit",
  );

  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("FILEGRAPH_"),
    ),
  );

  env.FILEGRAPH_SET = "repo0";
  env.FILEGRAPH_JOBS = "1";
  let output = "";

  const watcher = spawn(
    process.execPath,
    ["--import", loader, path.join(host, "src/cli/watch.ts")],
    {
      cwd: host,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  watcher.stdout.on("data", (data) => {
    output += data.toString();
  });

  watcher.stderr.on("data", (data) => {
    output += data.toString();
  });

  const closed = once(watcher, "close");

  const count = (text: string) => output.split(text).length - 1;

  async function until(check: () => boolean, description: string) {
    const deadline = Date.now() + 25000;

    while (!check()) {
      assert.equal(
        watcher.exitCode,
        null,
        output.slice(-5000),
      );

      assert(Date.now() < deadline, `${description}\n${output.slice(-5000)}`);
      await delay(25);
    }
  }

  function query(sql: string) {
    const db = openIndexRead(dbPath);

    try {
      return db.prepare(sql).all();
    }

    finally {
      db.close();
    }
  }

  try {
    await until(() => count("[watch] ready") === 1, "initial publication");

    await inspect({
      roots,
      host,
      hold,
      alias,
      configure,
      count,
      until,
      query,
      output: () => output,
    });
  }

  finally {
    fs.rmSync(hold, { force: true });
    watcher.kill("SIGTERM");

    const force = setTimeout(() => watcher.kill("SIGKILL"), 7000);

    await closed;
    clearTimeout(force);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

for (const extension of ["js", "ts"] as const) {
  for (const rootCount of [1, 2]) {
    test(
      `tsconfig changed between resolution and commit remains current (${extension}, ${rootCount} roots)`,
      { timeout: 70000 },
      async () => {
        await fixture(
          rootCount,
          async function configRace(f) {
            assert.deepEqual(
              f.query(
                `SELECT origin_file FROM fact WHERE repo='repo0' AND file='use.${extension}' AND role='call'`,
              ),
              [{ origin_file: `a.${extension}` }],
            );

            fs.writeFileSync(f.hold, "hold");
            f.alias(`x.${extension}`);

            await f.until(
              () => f.output().includes("[audit] before commit"),
              "paused after resolving x.js",
            );

            f.alias(`a.${extension}`);
            await delay(250);
            fs.unlinkSync(f.hold);

            await f.until(
              () => f.count("[watch] ready") >= 3,
              "queued config update published",
            );

            await delay(500);

            const actual = f.query(
              `SELECT origin_file FROM fact WHERE repo='repo0' AND file='use.${extension}' AND role='call'`,
            );

            assert.deepEqual(
              actual,
              [{ origin_file: `a.${extension}` }],
              "last tsconfig must determine the persisted call target",
            );

            const graph = buildFileGraph(
              f.roots[0]!.path,
              createJavascriptPack(f.roots[0]!.path),
            );

            const clean = buildFactsMap(graph.fileMap)[
              `use.${extension}`
            ]!.facts.find((fact) => fact.role === "call");

            assert.deepEqual(actual, [{ origin_file: clean?.origin?.file }]);
          },
          extension,
        );
      },
    );
  }
}

test(
  "watch removes absent roots only after a successful build of the current catalog",
  { timeout: 70000 },
  async () => {
    await fixture(2, async function rootRemoval(f) {
      assert.deepEqual(f.query("SELECT name FROM repo ORDER BY name"), [
        { name: "repo0" },
        { name: "repo1" },
      ]);

      f.configure([
        f.roots[0]!,
        { name: "missing", path: path.join(f.host, "missing") },
      ]);

      await f.until(
        () => f.count("[watch] error:") > 0,
        "failed build reported",
      );

      assert.deepEqual(f.query("SELECT name FROM repo ORDER BY name"), [
        { name: "repo0" },
        { name: "repo1" },
      ]);

      f.configure(f.roots.slice(0, 1));

      await f.until(
        () => f.count("[watch] ready") >= 2,
        "root removal published",
      );

      const actual = f.query("SELECT name FROM repo ORDER BY name");

      assert.deepEqual(
        actual,
        [{ name: "repo0" }],
        "removed root must not remain in the database",
      );

      for (const table of [
        "file",
        "fact",
        "chunk",
        "repo_watch",
        "file_parse",
      ]) {
        assert.deepEqual(
          f.query(`SELECT repo FROM ${table} WHERE repo = 'repo1'`),
          [],
        );
      }
    });
  },
);

test(
  "watch defers root cleanup when the catalog changes during a build",
  { timeout: 70000 },
  async () => {
    await fixture(2, async function rootRace(f) {
      fs.writeFileSync(f.hold, "hold");
      f.configure(f.roots.slice(0, 1));

      await f.until(
        () => f.output().includes("[audit] before commit"),
        "paused before old catalog publication",
      );

      f.configure(f.roots);
      await delay(250);
      fs.unlinkSync(f.hold);

      await f.until(
        () => f.count("[watch] ready") >= 2,
        "old build completed without pruning the restored root",
      );

      assert.deepEqual(f.query("SELECT name FROM repo ORDER BY name"), [
        { name: "repo0" },
        { name: "repo1" },
      ]);

      await f.until(
        () => f.count("[watch] ready") >= 3,
        "new catalog published",
      );

      assert.deepEqual(f.query("SELECT name FROM repo ORDER BY name"), [
        { name: "repo0" },
        { name: "repo1" },
      ]);

      assert.deepEqual(f.query("PRAGMA foreign_key_check"), []);
    });
  },
);
