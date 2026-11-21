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

it(
  "watches isolated roots and publishes current graph to a running stdio MCP",
  { timeout: 240_000 },
  async () => {
    const project = path.resolve(".");

    const temporary = fs.mkdtempSync(
      path.join(os.tmpdir(), "filegraph-watch-"),
    );

    const host = path.join(temporary, "host");
    const workspace = path.join(temporary, "workspace");
    const app = path.join(workspace, "app");
    const lib = path.join(workspace, "lib");
    const catalog = path.join(host, ".SymbolTrail/index-roots.json");
    const loader = path.join(project, "node_modules/tsx/dist/loader.mjs");

    fs.mkdirSync(app, { recursive: true });
    fs.mkdirSync(lib, { recursive: true });
    fs.mkdirSync(path.dirname(catalog), { recursive: true });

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

    function write(file: string, text: string) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }

    function roots(library = lib) {
      write(
        catalog,
        JSON.stringify({
          active: "fixture",
          db: [
            {
              root: "fixture",
              roots: [
                { name: "fixture", path: app },
                { name: "lib", path: library },
              ],
            },
          ],
        }),
      );
    }

    function alias(target: string) {
      write(
        path.join(workspace, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { baseUrl: "./app", paths: { "@target": [target] } },
        }),
      );
    }

    roots();
    alias("a.js");

    write(
      path.join(app, "a.js"),
      "export function foo(value) { return value + 1; }\n",
    );

    write(
      path.join(app, "x.js"),
      "export function foo(value) { return value - 1; }\n",
    );

    write(
      path.join(app, "b.js"),
      "import { foo } from '@target';\nexport function bar() { return foo(1); }\n",
    );

    write(
      path.join(lib, "package.json"),
      '{"name":"@test/lib","exports":"./index.js"}',
    );

    write(
      path.join(lib, "index.js"),
      "export function other() { return 1; }\n",
    );

    write(
      path.join(app, "linked.js"),
      "import { other } from '@test/lib';\nexport function linked() { return other(); }\n",
    );

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name, value]) =>
          !name.startsWith("FILEGRAPH_") && value !== undefined,
      ),
    ) as Record<string, string>;

    env.FILEGRAPH_SET = "fixture";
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

    watcher.stdout.on("data", (data: Buffer) => {
      output += data.toString();
    });

    watcher.stderr.on("data", (data: Buffer) => {
      output += data.toString();
    });

    const closed = once(watcher, "close");
    const client = new Client({ name: "watch-integration", version: "1" });
    let connected = false;

    const count = (marker: string) => output.split(marker).length - 1;

    async function waitFor(
      check: () => boolean,
      description: string,
      active: { exitCode: number | null } = watcher,
      logs = () => output,
    ) {
      const deadline = Date.now() + 20_000;

      while (!check()) {
        assert.equal(
          active.exitCode,
          null,
          `watch exited: ${logs().slice(-8000)}`,
        );

        assert(
          Date.now() < deadline,
          `Timed out: ${description}\n${logs().slice(-8000)}`,
        );

        await delay(50);
      }
    }

    async function update(change: () => void) {
      const ready = count("[watch] ready");
      change();

      await waitFor(
        () => count("[watch] ready") > ready,
        "publication after change",
      );
    }

    async function callers(file: string, symbol: string, repo = "fixture") {
      const result = await client.callTool({
        name: "callers",
        arguments: { queries: [{ file, symbol, repo }] },
      });

      assert.equal(Boolean(result.isError), false);
      const content = result.content as { type: string; text?: string }[];

      return content
        .filter((item) => item.type === "text")
        .map((item) => item.text)
        .join("\n");
    }

    try {
      await waitFor(() => count("[watch] ready") >= 1, "initial publication");

      const transport = new StdioClientTransport({
        command: process.execPath,
        args: ["--import", loader, path.join(host, "src/mcp-graph/index.ts")],
        cwd: host,
        env,
        stderr: "pipe",
      });

      transport.stderr?.on("data", () => {});
      await client.connect(transport);
      connected = true;
      assert.match(await callers("a.js", "foo"), /b\.js/);

      assert.match(
        await callers(
          "index.js",
          "other",
          "lib",
        ),
        /linked\.js/,
      );

      await update(() =>
        write(
          path.join(app, "c.js"),
          "import { foo } from './a.js';\nexport const value = foo(2);\n",
        ),
      );

      assert.match(await callers("a.js", "foo"), /c\.js/);
      const builds = count("[watch] build");

      await update(() => {
        for (let value = 3; value <= 10; value += 1) {
          write(
            path.join(app, "c.js"),
            `import { foo } from './a.js';\nexport const value = foo(${value});\n`,
          );
        }
      });

      assert.match(await callers("a.js", "foo"), /foo\(10\)/);
      await delay(700);

      assert.equal(
        count("[watch] build"),
        builds + 1,
        `burst produces one build; catalog writes do not loop\n${output}`,
      );

      const beforeMidBuild = count("[watch] build");
      const beforeMidReady = count("[watch] ready");

      const stalePublication =
        "[watch] error: Index inputs changed before publication";

      const beforeMidStale = count(stalePublication);

      write(
        path.join(app, "c.js"),
        "import { foo } from './a.js';\nexport const value = foo(11);\n",
      );

      await waitFor(
        () => count("[watch] build") > beforeMidBuild,
        "build started",
      );

      write(
        path.join(app, "c.js"),
        "import { foo } from './a.js';\nexport const value = foo(12);\n",
      );

      await waitFor(
        () =>
          count("[watch] build") >= beforeMidBuild + 2 &&
          count("[watch] ready") >= beforeMidReady + 1 &&
          count("[watch] ready") + count(stalePublication) >=
            beforeMidReady + beforeMidStale + 2,
        "queued save during build",
      );

      assert.match(await callers("a.js", "foo"), /foo\(12\)/);

      await update(() =>
        fs.renameSync(path.join(app, "c.js"), path.join(app, "d.js")),
      );

      assert.match(await callers("a.js", "foo"), /d\.js/);
      assert.doesNotMatch(await callers("a.js", "foo"), /c\.js/);
      await update(() => fs.unlinkSync(path.join(app, "d.js")));
      assert.doesNotMatch(await callers("a.js", "foo"), /d\.js/);

      await update(() =>
        write(
          path.join(app, "folder/c.js"),
          "import { foo } from '../a.js';\nexport const value = foo(20);\n",
        ),
      );

      assert.match(await callers("a.js", "foo"), /folder\/c\.js/);

      await update(() =>
        fs.renameSync(path.join(app, "folder"), path.join(app, "renamed")),
      );

      assert.match(await callers("a.js", "foo"), /renamed\/c\.js/);
      assert.doesNotMatch(await callers("a.js", "foo"), /folder\/c\.js/);
      await update(() => alias("x.js"));
      assert.doesNotMatch(await callers("a.js", "foo"), /b\.js/);
      assert.match(await callers("x.js", "foo"), /b\.js/);

      await update(() => {
        write(
          path.join(app, "ui/index.js"),
          "export function foo() { return 1; }\n",
        );

        alias("ui/index.js");
      });

      assert.match(await callers("ui/index.js", "foo"), /b\.js/);

      await update(() =>
        write(
          path.join(app, "ui/use.js"),
          "import { foo } from './index.js';\nexport const value = foo();\n",
        ),
      );

      assert.match(await callers("ui/index.js", "foo"), /ui\/use\.js/);

      await update(() => {
        fs.renameSync(path.join(app, "ui"), path.join(app, "uiz"));
        alias("uiz/index.js");
      });

      assert.match(await callers("uiz/index.js", "foo"), /b\.js/);
      assert.match(await callers("uiz/index.js", "foo"), /uiz\/use\.js/);

      assert.doesNotMatch(
        await callers("ui/index.js", "foo"),
        /b\.js|ui\/use\.js/,
      );

      await update(() => {
        fs.renameSync(path.join(app, "uiz"), path.join(app, "ui"));
        alias("ui/index.js");
      });

      assert.match(await callers("ui/index.js", "foo"), /b\.js/);
      assert.match(await callers("ui/index.js", "foo"), /ui\/use\.js/);

      assert.doesNotMatch(
        await callers("uiz/index.js", "foo"),
        /b\.js|uiz\/use\.js/,
      );

      await update(() => alias("x.js"));
      assert.match(await callers("x.js", "foo"), /b\.js/);

      await update(() => {
        write(
          path.join(lib, "alternate.js"),
          "export function other() { return 2; }\n",
        );

        write(
          path.join(lib, "package.json"),
          '{"name":"@test/lib","exports":"./alternate.js"}',
        );
      });

      assert.match(
        await callers(
          "alternate.js",
          "other",
          "lib",
        ),
        /linked\.js/,
      );

      assert.doesNotMatch(
        await callers(
          "index.js",
          "other",
          "lib",
        ),
        /linked\.js/,
      );

      const quietBuilds = count("[watch] build");

      write(
        path.join(app, "node_modules/ignored/a.js"),
        "export const ignored = 1;",
      );

      write(path.join(app, "node_modules/ignored/package.json"), "{}");
      write(path.join(app, "dist/a.js"), "export const ignored = 1;");
      write(path.join(app, "a.generated.js"), "export const ignored = 1;");
      write(path.join(app, "a.d.ts"), "export declare const ignored: number;");
      await delay(1000);

      assert.equal(
        count("[watch] build"),
        quietBuilds,
        "excluded paths do not trigger builds",
      );

      // Превышаем порог запуска процессов снимков и меняем каталог во время сборки.
      const nextLib = path.join(app, "nested-lib");

      write(
        path.join(nextLib, "package.json"),
        '{"name":"@test/lib","exports":"./index.js"}',
      );

      write(
        path.join(nextLib, "index.js"),
        "export function other() { return 42; }\n",
      );

      const beforeRootsBuild = count("[watch] build");
      const beforeRootsReady = count("[watch] ready");

      for (let index = 0; index < 35; index += 1)
        write(
          path.join(app, `extra-${index}.js`),
          `export const extra = ${index};`,
        );

      await waitFor(
        () => count("[watch] build") > beforeRootsBuild,
        "build before root reconfiguration",
      );

      roots(nextLib);

      await waitFor(
        () => count("[watch] ready") >= beforeRootsReady + 2,
        "new roots publication",
      );

      assert.equal(
        JSON.parse(fs.readFileSync(catalog, "utf8")).db[0].roots[1].path,
        nextLib,
      );

      assert.match(
        await callers(
          "index.js",
          "other",
          "lib",
        ),
        /linked\.js/,
      );

      await update(() =>
        write(
          path.join(nextLib, "index.js"),
          "export function changed() { return 42; }\n",
        ),
      );

      assert.doesNotMatch(
        await callers(
          "index.js",
          "changed",
          "lib",
        ),
        /linked\.js/,
      );

      const beforeFailure = count("[watch] error:");
      const beforeRecovery = count("[watch] ready");
      const moved = path.join(workspace, "app-away");
      fs.renameSync(app, moved);

      await waitFor(
        () => count("[watch] error:") > beforeFailure,
        "missing root reported",
      );

      assert.equal(
        count("[watch] ready"),
        beforeRecovery,
        "failed build is not ready",
      );

      assert.match(await callers("x.js", "foo"), /b\.js/);
      fs.renameSync(moved, app);

      await waitFor(
        () => count("[watch] ready") > beforeRecovery,
        "root recovery",
      );

      await update(() => alias("a.js"));
      assert.match(await callers("a.js", "foo"), /b\.js/);

      const invalidCatalogErrors = count("[watch] error:");
      const savedCatalog = fs.readFileSync(catalog, "utf8");
      write(catalog, "{");

      await waitFor(
        () => count("[watch] error:") > invalidCatalogErrors,
        "invalid catalog reported",
      );

      await update(() => write(catalog, savedCatalog));
      assert.match(await callers("a.js", "foo"), /b\.js/);

      console.log(
        `watch integration: ${count("[watch] build")} builds, ${count("[watch] ready")} ready, recovery verified`,
      );

      // Проверяем остановку watcher в начале новой сборки.
      const stopOnBuild = (data: Buffer) => {
        if (data.toString().includes("[watch] build")) watcher.kill("SIGTERM");
      };

      watcher.stderr.on("data", stopOnBuild);
      write(path.join(app, "stop.js"), "export const stop = true;\n");
      await closed;
      watcher.stderr.removeListener("data", stopOnBuild);

      // Проверяем запуск без каталога через позиционные пути и FILEGRAPH_ROOTS.
      const standalone = path.join(workspace, "standalone");

      for (const positional of [true, false]) {
        write(path.join(standalone, "a.js"), "export const initial = 1;\n");
        fs.unlinkSync(catalog);

        const smokeEnv = {
          ...env,
          FILEGRAPH_SET: "",
          FILEGRAPH_ROOTS: positional ? "" : standalone,
          FILEGRAPH_ROOT: path.join(workspace, "missing-fallback"),
        };

        let smokeOutput = "";

        const smoke = spawn(
          process.execPath,
          [
            "--import",
            loader,
            path.join(host, "src/cli/watch.ts"),
            ...(positional ? [standalone] : []),
          ],
          { cwd: host, env: smokeEnv, stdio: ["ignore", "pipe", "pipe"] },
        );

        smoke.stderr.on("data", (data: Buffer) => {
          smokeOutput += data.toString();
        });

        smoke.stdout.on("data", () => {});
        const smokeClosed = once(smoke, "close");

        const readyCount = () => smokeOutput.split("[watch] ready").length - 1;

        const smokeClient = new Client({
          name: "watch-bootstrap",
          version: "1",
        });

        let smokeConnected = false;

        try {
          await waitFor(
            () => readyCount() >= 1,
            "bootstrap initial publication",
            smoke,
            () => smokeOutput,
          );

          assert.equal(
            smoke.exitCode,
            null,
            smokeOutput,
          );

          await delay(700);

          assert.equal(
            readyCount(),
            1,
            `own catalog creation does not rebuild\n${smokeOutput}`,
          );

          await smokeClient.connect(
            new StdioClientTransport({
              command: process.execPath,
              args: [
                "--import",
                loader,
                path.join(host, "src/mcp-graph/index.ts"),
              ],
              cwd: host,
              env: { ...smokeEnv, FILEGRAPH_SET: "standalone" },
              stderr: "ignore",
            }),
          );

          smokeConnected = true;
          write(path.join(standalone, "a.js"), "export const changed = 2;\n");

          await waitFor(
            () => readyCount() >= 2,
            "bootstrap source update",
            smoke,
            () => smokeOutput,
          );

          const result = await smokeClient.callTool({
            name: "callers",
            arguments: { queries: [{ file: "a.js", symbol: "changed" }] },
          });

          assert.equal(Boolean(result.isError), false);

          assert.match(
            JSON.stringify(result.content),
            /changed a\.js:\d+:\d+ variable/,
          );

          assert.doesNotMatch(smokeOutput, /\[watch\] error/);
        }

        finally {
          if (smokeConnected) await smokeClient.close();

          smoke.kill("SIGTERM");

          const force = setTimeout(() => smoke.kill("SIGKILL"), 7000);

          try {
            await smokeClosed;
          }

          finally {
            clearTimeout(force);
          }
        }
      }
    }

    finally {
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
