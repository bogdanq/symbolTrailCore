import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Fixture } from "./property-key-fixture.ts";
import { FIND_ARGS, CONTEXT_ARGS } from "./property-key-query-fixture.ts";

type QueryOutput = { find: string; context: string };

function externalEnvironment(): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("FILEGRAPH_") && value !== undefined)
      env[name] = value;
  }

  env.FILEGRAPH_SET = "app";
  env.FILEGRAPH_JOBS = "1";

  return env;
}

export function installMcpHost(input: Fixture): void {
  fs.cpSync(
    path.resolve("src"),
    path.join(input.host, "src"),
    {
      recursive: true,
      filter: (source) => !/\.(test|spec)\.[cm]?[jt]sx?$/.test(source),
    },
  );

  fs.symlinkSync(
    path.resolve("node_modules"),
    path.join(input.host, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.writeFileSync(path.join(input.host, "package.json"), '{"type":"module"}');

  fs.writeFileSync(
    path.join(input.host, ".SymbolTrail/index-roots.json"),
    JSON.stringify({
      active: "app",
      db: [{ root: "app", roots: [{ name: "app", path: input.root }] }],
    }),
  );
}

function runCli(input: Fixture, tool: string, query: object): string {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      path.resolve("node_modules/tsx/dist/loader.mjs"),
      path.join(input.host, "src/mcp-graph/cli/index.ts"),
      `${tool}(${JSON.stringify({ queries: [query] })})`,
    ],
    {
      cwd: input.host,
      env: externalEnvironment(),
      encoding: "utf8",
      timeout: 30_000,
    },
  );

  assert.ifError(result.error);

  assert.equal(
    result.status,
    0,
    result.stderr,
  );

  return result.stdout.trim();
}

export function assertCliOutputs(input: Fixture, expected: QueryOutput): void {
  assert.equal(
    runCli(
      input,
      "find",
      FIND_ARGS,
    ),
    expected.find,
  );

  assert.equal(
    runCli(
      input,
      "context",
      CONTEXT_ARGS,
    ),
    expected.context,
  );
}

function toolText(content: unknown): string {
  assert.ok(Array.isArray(content));
  const blocks: unknown[] = content;

  return blocks
    .map((block) => {
      if (
        block == null ||
        typeof block !== "object" ||
        !("type" in block) ||
        block.type !== "text"
      )
        return "";

      assert.ok("text" in block && typeof block.text === "string");

      return block.text;
    })
    .join("\n");
}

export async function assertStdioOutputs(
  input: Fixture,
  expected: QueryOutput,
): Promise<void> {
  const client = new Client({ name: "property-key-index", version: "1" });

  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          "--import",
          path.resolve("node_modules/tsx/dist/loader.mjs"),
          path.join(input.host, "src/mcp-graph/index.ts"),
        ],
        cwd: input.host,
        env: externalEnvironment(),
        stderr: "pipe",
      }),
    );

    for (const [tool, query] of [
      ["find", FIND_ARGS],
      ["context", CONTEXT_ARGS],
    ] as const) {
      const result = await client.callTool({
        name: tool,
        arguments: { queries: [query] },
      });

      assert.equal(Boolean(result.isError), false);
      assert.equal(toolText(result.content), expected[tool]);
    }
  }

  finally {
    await client.close();
  }
}
