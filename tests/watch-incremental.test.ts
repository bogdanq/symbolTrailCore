import { it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openIndex, openIndexRead } from "../src/sqlite/store.ts";
import { installPipelineBarrier } from "./helpers/pipeline-barrier.ts";

it(
  "rapid saves across four roots keep writes incremental and publish the last parsed behavior",
  { timeout: 90_000 },
  async () => {
    const project = path.resolve(".");

    const temporary = fs.mkdtempSync(
      path.join(os.tmpdir(), "watch-incremental-"),
    );

    const host = path.join(temporary, "host");

    const roots = Array.from({ length: 4 }, (_, index) => ({
      name: `repo${index}`,
      path: path.join(temporary, `repo${index}`),
    }));

    const loader = path.join(project, "node_modules/tsx/dist/loader.mjs");
    const dbPath = path.join(host, ".SymbolTrail/db/repo0/index.sqlite");
    const hold = path.join(host, ".SymbolTrail/test-hold");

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
    fs.mkdirSync(path.dirname(hold), { recursive: true });

    fs.writeFileSync(
      path.join(host, ".SymbolTrail/index-roots.json"),
      JSON.stringify({
        active: "repo0",
        db: [{ root: "repo0", roots }],
      }),
    );

    for (const root of roots) {
      fs.mkdirSync(root.path);

      for (let index = 0; index < 40; index += 1) {
        fs.writeFileSync(
          path.join(root.path, `stable-${index}.js`),
          `export const stable = ${index};\n`,
        );
      }
    }

    const source = path.join(roots[0]!.path, "a.js");

    const code = (callee: string, version: number) =>
      `export function foo() { return ${callee}(); }\nfunction first() { return ${version}; }\nfunction second() { return ${version + 1}; }\n`;

    fs.writeFileSync(source, code("first", 0));

    installPipelineBarrier(
      host,
      hold,
      "[test] before commit",
    );

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name, value]) =>
          !name.startsWith("FILEGRAPH_") && value !== undefined,
      ),
    ) as Record<string, string>;

    env.FILEGRAPH_SET = "repo0";
    env.FILEGRAPH_JOBS = "1";

    const watcher = spawn(
      process.execPath,
      ["--import", loader, path.join(host, "src/cli/watch.ts")],
      { cwd: host, env, stdio: ["ignore", "pipe", "pipe"] },
    );

    let output = "";

    watcher.stderr.on("data", (data: Buffer) => {
      output += data.toString();
    });

    watcher.stdout.on("data", (data: Buffer) => {
      output += data.toString();
    });

    const closed = once(watcher, "close");
    const client = new Client({ name: "watch-incremental", version: "1" });
    let connected = false;

    const count = (text: string) => output.split(text).length - 1;

    async function until(check: () => boolean, description: string) {
      const deadline = Date.now() + 25_000;

      while (!check()) {
        assert.equal(
          watcher.exitCode,
          null,
          output.slice(-5000),
        );

        assert(Date.now() < deadline, `${description}\n${output.slice(-5000)}`);
        await delay(30);
      }
    }

    try {
      await until(() => count("[watch] ready") === 1, "initial index");

      const initialTotals = [
        ...output.matchAll(/parse\s+\d+%\s+\d+\/(\d+) files/g),
      ].map((match) => Number(match[1]));

      assert(initialTotals.length > 0);

      assert(
        initialTotals.every((total) => total === 161),
        "initial total must not grow as roots announce progress",
      );

      const audit = openIndex(dbPath);

      try {
        audit.exec(`CREATE TABLE test_writes (repo TEXT, file TEXT);
        CREATE TRIGGER test_file_update AFTER UPDATE ON file BEGIN
          INSERT INTO test_writes VALUES (new.repo, new.id);
        END;
        CREATE TRIGGER test_file_insert AFTER INSERT ON file BEGIN
          INSERT INTO test_writes VALUES (new.repo, new.id);
        END;
        CREATE TRIGGER test_file_delete AFTER DELETE ON file BEGIN
          INSERT INTO test_writes VALUES (old.repo, old.id);
        END;
        CREATE TRIGGER test_fact_delete AFTER DELETE ON fact_data BEGIN
          INSERT INTO test_writes VALUES (
            old.repo, (SELECT file FROM fact_file WHERE id = old.file_id)
          );
        END;`);
      }

      finally {
        audit.close();
      }

      const before = output.length;
      fs.writeFileSync(hold, "hold");
      fs.writeFileSync(source, code("first", 1));

      await until(
        () => output.includes("[test] before commit"),
        "pause after parse",
      );

      for (let version = 2; version <= 6; version += 1) {
        const replacement = path.join(roots[0]!.path, ".a.js.tmp");
        fs.writeFileSync(replacement, code("second", version));
        fs.renameSync(replacement, source);
        await delay(40);
      }

      await delay(150);
      fs.unlinkSync(hold);
      await until(() => count("[watch] ready") >= 3, "pending saves published");
      await delay(700);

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

      const result = await client.callTool({
        name: "context",
        arguments: {
          queries: [
            {
              repo: "repo0",
              file: "a.js",
              symbol: "foo",
              direction: "outgoing",
            },
          ],
        },
      });

      assert.equal(Boolean(result.isError), false);
      assert.match(JSON.stringify(result.content), /call second/);
      assert.doesNotMatch(JSON.stringify(result.content), /call first/);
      const db = openIndexRead(dbPath);

      try {
        const changed = db
          .prepare("SELECT DISTINCT repo, file FROM test_writes")
          .all();

        assert.deepEqual(
          changed,
          [{ repo: "repo0", file: "a.js" }],
          "saves must not delete unchanged file/fact rows",
        );

        assert.deepEqual(
          db
            .prepare(
              "SELECT repo, count(*) AS n FROM file GROUP BY repo ORDER BY repo",
            )
            .all(),
          [
            { repo: "repo0", n: 41 },
            { repo: "repo1", n: 40 },
            { repo: "repo2", n: 40 },
            { repo: "repo3", n: 40 },
          ],
        );
      }

      finally {
        db.close();
      }

      const passes = output.slice(before);

      assert.doesNotMatch(
        passes,
        /tsc\s+\d+%\s+\d+\/4 repos/,
        "unchanged roots must not repeat type analysis",
      );

      const totals = [
        ...passes.matchAll(/parse\s+\d+%\s+\d+\/(\d+) files/g),
      ].map((match) => Number(match[1]));

      assert(totals.length > 0);

      assert(
        totals.every((total) => total === 1),
        `only changed file should be parsed: ${totals.join(",")}`,
      );

      function writeAlias(directory: string) {
        fs.writeFileSync(
          path.join(roots[0]!.path, "tsconfig.json"),
          JSON.stringify({
            compilerOptions: {
              paths: { "@target": [`./${directory}/index.js`] },
            },
          }),
        );
      }

      const beforeAlias = count("[watch] ready");
      fs.mkdirSync(path.join(roots[0]!.path, "ui"));

      fs.writeFileSync(
        path.join(roots[0]!.path, "ui/index.js"),
        "export function target() { return 1; }\n",
      );

      fs.writeFileSync(
        path.join(roots[0]!.path, "consumer.js"),
        "import { target } from '@target';\nexport const result = target();\n",
      );

      writeAlias("ui");

      await until(
        () => count("[watch] ready") > beforeAlias,
        "alias published",
      );

      const resetAudit = openIndex(dbPath);

      try {
        resetAudit.exec("DELETE FROM test_writes");
      }

      finally {
        resetAudit.close();
      }

      const beforeRename = count("[watch] ready");
      const renameLog = output.length;

      fs.renameSync(
        path.join(roots[0]!.path, "ui"),
        path.join(roots[0]!.path, "uiz"),
      );

      writeAlias("uiz");

      await until(
        () => count("[watch] ready") > beforeRename,
        "rename and alias published",
      );

      const renamed = await client.callTool({
        name: "context",
        arguments: {
          queries: [
            {
              repo: "repo0",
              file: "uiz/index.js",
              symbol: "target",
              direction: "incoming",
            },
          ],
        },
      });

      assert.match(JSON.stringify(renamed.content), /consumer\.js/);
      const afterRename = openIndexRead(dbPath);

      try {
        assert.deepEqual(
          afterRename
            .prepare("SELECT DISTINCT repo FROM test_writes ORDER BY repo")
            .all(),
          [{ repo: "repo0" }],
          "a local alias change must not rewrite unrelated roots",
        );

        assert.equal(
          (
            afterRename
              .prepare(
                "SELECT count(*) AS n FROM file WHERE repo = ? AND id LIKE ?",
              )
              .get("repo0", "ui/%") as { n: number }
          ).n,
          0,
          "old directory paths must be removed",
        );
      }

      finally {
        afterRename.close();
      }

      assert.doesNotMatch(output.slice(renameLog), /tsc repo[123] start/);

      console.log(
        "watch incremental: rapid saves and alias/rename stay within repo0; latest links verified by MCP",
      );
    }

    finally {
      fs.rmSync(hold, { force: true });

      if (connected) await client.close();

      watcher.kill("SIGTERM");

      const force = setTimeout(() => watcher.kill("SIGKILL"), 7000);

      try {
        await closed;
      }

      finally {
        clearTimeout(force);
        fs.rmSync(temporary, { recursive: true, force: true });
      }
    }
  },
);
