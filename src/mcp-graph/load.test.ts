import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openIndex, writeRepo, missingDbError } from "../sqlite/store.ts";
import { sample } from "./facts-query/fixtures.ts";

it("preserves SQLite opening failures through the loader, stdio and CLI", async (context) => {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "mcp-load-")),
  );

  const previousSet = process.env.FILEGRAPH_SET;
  const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

  context.after(() => {
    if (previousSet === undefined) delete process.env.FILEGRAPH_SET;

    else process.env.FILEGRAPH_SET = previousSet;

    fs.rmSync(root, { recursive: true, force: true });
  });

  fs.cpSync(
    path.resolve("src"),
    path.join(root, "src"),
    {
      recursive: true,
      filter: (file) =>
        !file.endsWith(".test.ts") && path.basename(file) !== "README.md",
    },
  );

  fs.symlinkSync(
    path.resolve("node_modules"),
    path.join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');

  const { loadIndex }: typeof import("./load.ts") = await import(
    pathToFileURL(path.join(root, "src/mcp-graph/load.ts")).href
  );

  function databasePath(name: string): string {
    return path.join(root, `.SymbolTrail/db/${name}/index.sqlite`);
  }

  function publish(name: string): void {
    const db = openIndex(databasePath(name));
    const graph = sample();

    try {
      writeRepo(
        db,
        "fixture",
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "load-fixture" },
      );
    }

    finally {
      db.close();
    }
  }

  async function checkTransports(expected: RegExp | string, failed = true) {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );

    const client = new Client({ name: "load-errors", version: "1" });

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", loader, path.join(root, "src/mcp-graph/index.ts")],
      cwd: root,
      env,
      stderr: "pipe",
    });

    transport.stderr?.on("data", () => {});

    try {
      await client.connect(transport);

      const result = await client.callTool({
        name: "find",
        arguments: { queries: [{ name: "foo", raw: true }] },
      });

      assert.equal(Boolean(result.isError), failed);
      assert.ok(Array.isArray(result.content));

      const text = result.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");

      const cli = spawnSync(
        process.execPath,
        [
          "--import",
          loader,
          path.join(root, "src/mcp-graph/cli/index.ts"),
          'find({ queries: [{ name: "foo", raw: true }] })',
        ],
        { cwd: root, env, encoding: "utf8", timeout: 10_000 },
      );

      assert.equal(cli.error, undefined);

      assert.equal(
        cli.status,
        failed ? 1 : 0,
        cli.stderr,
      );

      const cliText = cli.stdout + cli.stderr;

      if (typeof expected === "string") {
        assert.equal(text, expected);
        assert.ok(cliText.includes(expected), cliText);
      }

      else {
        assert.match(text, expected);
        assert.match(cliText, expected);
        assert.doesNotMatch(text, /соберите граф/);
        assert.doesNotMatch(cliText, /соберите граф/);
      }
    }

    finally {
      await client.close();
    }
  }

  await context.test(
    "missing database keeps the index-building hint",
    async () => {
      process.env.FILEGRAPH_SET = "missing";
      const error = missingDbError(databasePath("missing"));
      assert.deepEqual(loadIndex(), { error });
      await checkTransports(error);
      assert.equal(fs.existsSync(databasePath("missing")), false);
    },
  );

  const permissionsUnsupported =
    process.platform === "win32" || process.getuid?.() === 0;

  await context.test(
    "existing unreadable database keeps SQLITE_CANTOPEN",
    {
      skip: permissionsUnsupported,
    },
    async () => {
      process.env.FILEGRAPH_SET = "unreadable";
      publish("unreadable");
      const file = databasePath("unreadable");
      fs.chmodSync(file, 0o000);

      try {
        assert.equal(fs.statSync(file).isFile(), true);
        assert.throws(loadIndex, { code: "SQLITE_CANTOPEN" });
        await checkTransports(/unable to open database file/);
      }

      finally {
        fs.chmodSync(file, 0o600);
      }
    },
  );

  await context.test(
    "inaccessible parent directory keeps EACCES",
    {
      skip: permissionsUnsupported,
    },
    async () => {
      process.env.FILEGRAPH_SET = "unsearchable";
      publish("unsearchable");
      const directory = path.dirname(databasePath("unsearchable"));
      fs.chmodSync(directory, 0o000);

      try {
        assert.throws(loadIndex, { code: "EACCES" });
        await checkTransports(/EACCES.*permission denied/);
      }

      finally {
        fs.chmodSync(directory, 0o700);
      }
    },
  );

  await context.test("invalid database keeps SQLITE_NOTADB", async () => {
    process.env.FILEGRAPH_SET = "invalid";
    const file = databasePath("invalid");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "This is not a SQLite database");
    assert.throws(loadIndex, { code: "SQLITE_NOTADB" });
    await checkTransports(/file is not a database/);
  });

  await context.test("valid database loads its index", async () => {
    process.env.FILEGRAPH_SET = "valid";
    publish("valid");
    const index = loadIndex();
    assert.ok(!("error" in index));

    try {
      assert.equal(index.dbPath, databasePath("valid"));
      assert.equal(index.graphs.length, 1);
      await checkTransports(/^points=6 files=3/m, false);
    }

    finally {
      index.db?.close();
    }
  });
});
