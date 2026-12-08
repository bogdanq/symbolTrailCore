import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  listRepos,
  openIndexRead,
  readPublication,
} from "../src/sqlite/store.ts";

for (const retainedCount of [1, 2]) {
  it(`normal indexing removes absent repositories with ${retainedCount} remaining roots`, async () => {
    const project = path.resolve(".");

    const temporary = fs.mkdtempSync(
      path.join(os.tmpdir(), "repo-membership-"),
    );

    const host = path.join(temporary, "host");
    const loader = path.join(project, "node_modules/tsx/dist/loader.mjs");
    const catalog = path.join(host, ".SymbolTrail/index-roots.json");
    const dbPath = path.join(host, ".SymbolTrail/db/app/index.sqlite");

    const roots = ["app", "ui", ...(retainedCount === 2 ? ["lib"] : [])].map(
      (name) => ({
        name,
        path: path.join(temporary, name),
      }),
    );

    const selected = roots.filter((root) => root.name !== "ui");

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name, value]) =>
          !name.startsWith("FILEGRAPH_") && value !== undefined,
      ),
    ) as Record<string, string>;

    env.FILEGRAPH_JOBS = "1";
    const client = new Client({ name: "repo-membership", version: "1" });
    let connected = false;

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

    function configure(members: typeof roots) {
      fs.writeFileSync(
        catalog,
        JSON.stringify({
          active: "app",
          db: [{ root: "app", roots: members }],
        }),
      );
    }

    function run(script = "src/index.ts", succeeds = true) {
      const result = spawnSync(
        process.execPath,
        ["--import", loader, script],
        {
          cwd: host,
          env,
          encoding: "utf8",
          timeout: 30_000,
        },
      );

      assert.ifError(result.error);

      if (succeeds)
        assert.equal(
          result.status,
          0,
          result.stdout + result.stderr,
        );

      else assert.notEqual(result.status, 0);
    }

    function names() {
      const db = openIndexRead(dbPath);

      try {
        return listRepos(db).map((repo) => repo.name);
      }

      finally {
        db.close();
      }
    }

    try {
      for (const root of roots) {
        fs.mkdirSync(root.path);

        fs.writeFileSync(
          path.join(root.path, "package.json"),
          JSON.stringify({ name: `@x/${root.name}`, exports: "./a.js" }),
        );

        for (let index = 0; index < 20; index++) {
          fs.writeFileSync(
            path.join(root.path, `extra-${index}.js`),
            `export const value = ${index};\n`,
          );
        }

        fs.writeFileSync(
          path.join(root.path, "a.js"),
          "export function foo() {}\n",
        );
      }

      fs.writeFileSync(
        path.join(roots[0]!.path, "use.js"),
        "import { foo } from '@x/ui';\nexport const value = foo();\n",
      );

      configure(roots);
      run();
      assert.deepEqual(names(), roots.map((root) => root.name).sort());

      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ["--import", loader, path.join(host, "src/mcp-graph/index.ts")],
          cwd: host,
          env,
          stderr: "ignore",
        }),
      );

      connected = true;

      const toolCall = {
        name: "context",
        arguments: {
          queries: [
            { repo: "ui", file: "a.js", symbol: "foo", direction: "incoming" },
          ],
        },
      };

      assert.match(
        JSON.stringify((await client.callTool(toolCall)).content),
        /use\.js/,
      );

      const otherDbPath = path.join(host, ".SymbolTrail/db/other/index.sqlite");
      fs.mkdirSync(path.dirname(otherDbPath), { recursive: true });
      fs.copyFileSync(dbPath, otherDbPath);
      const otherBefore = fs.readFileSync(otherDbPath);

      configure([
        ...selected,
        { name: "missing", path: path.join(temporary, "missing") },
      ]);

      run("src/index.ts", false);

      assert.ok(
        names().includes("ui"),
        "a failed build must not prune old repositories",
      );

      configure(selected);

      fs.writeFileSync(
        path.join(host, "watch-once.mjs"),
        `
        import { fork } from 'node:child_process';
        import { once } from 'node:events';
        import { collectRun } from './src/cli/args.ts';
        const child = fork('./src/code-index/run/watch/worker.ts', [], {
          execArgv: ['--import', ${JSON.stringify(loader)}], stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        });
        const exited = once(child, 'exit');
        child.send({ run: collectRun(), rebuild: false, changedPaths: [] });
        const [code] = await exited;
        process.exitCode = code ?? 1;
      `,
      );

      run("watch-once.mjs");

      assert.ok(
        names().includes("ui"),
        "the watch worker must defer repository cleanup to its parent",
      );

      const beforeCleanup = openIndexRead(dbPath);
      const revision = readPublication(beforeCleanup);
      beforeCleanup.close();
      run();
      assert.deepEqual(names(), selected.map((root) => root.name).sort());

      assert.doesNotMatch(
        JSON.stringify((await client.callTool(toolCall)).content),
        /function foo/,
        "an already running MCP must stop serving the removed repository",
      );

      assert.deepEqual(fs.readFileSync(otherDbPath), otherBefore);
      assert.ok(fs.existsSync(path.join(roots[1]!.path, "a.js")));
      const db = openIndexRead(dbPath);

      try {
        for (const table of ["file", "fact", "chunk", "repo_watch"]) {
          const row = db
            .prepare(`SELECT count(*) AS n FROM ${table} WHERE repo = ?`)
            .get("ui") as { n: number };

          assert.equal(
            row.n,
            0,
            `${table} retains removed repository data`,
          );
        }

        assert.deepEqual(
          db.prepare("SELECT id FROM file_edge WHERE to_repo = ?").all("ui"),
          [],
        );

        assert.deepEqual(
          db.prepare("SELECT id FROM fact WHERE origin_repo = ?").all("ui"),
          [],
        );

        const publication = readPublication(db);

        assert.notEqual(
          publication,
          revision,
          "removing a repo must publish a new revision",
        );

        db.close();
        run();
        const unchanged = openIndexRead(dbPath);

        try {
          assert.equal(readPublication(unchanged), publication);
        }

        finally {
          unchanged.close();
        }
      }

      finally {
        if (db.open) db.close();
      }
    }

    finally {
      if (connected) await client.close();

      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
}
