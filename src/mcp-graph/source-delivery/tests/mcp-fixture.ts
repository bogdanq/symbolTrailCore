import assert from "node:assert/strict";
import { cpSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { withFiles } from "../../facts-query/card/fixture.ts";
import { graphFromSources } from "../../prepared-delivery/fixture.ts";
import type { GraphData } from "../../types.ts";

type FixtureGraph = Pick<GraphData, "fileMap" | "factsMap">;

const FIXTURE_REPO = "fixture";

function prepareWorkspace(root: string): void {
  cpSync(
    path.resolve("src"),
    path.join(root, "src"),
    {
      recursive: true,
      filter: (file) =>
        !file.endsWith(".test.ts") && path.basename(file) !== "README.md",
    },
  );

  symlinkSync(
    path.resolve("node_modules"),
    path.join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
}

function publishIndex(root: string, graph: FixtureGraph): string {
  const database = path.join(
    root,
    `.SymbolTrail/db/${FIXTURE_REPO}/index.sqlite`,
  );

  const db = openIndex(database);

  try {
    writeRepo(
      db,
      FIXTURE_REPO,
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: "source-delivery" },
    );
  }

  finally {
    db.close();
  }

  return database;
}

function createMcpFixture(root: string, database: string) {
  const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    FILEGRAPH_SET: FIXTURE_REPO,
  };

  const clients: Client[] = [];

  return {
    database,
    repo: FIXTURE_REPO,
    async connect(): Promise<Client> {
      const client = new Client({ name: "source-delivery", version: "1" });
      clients.push(client);

      const transport = new StdioClientTransport({
        command: process.execPath,
        args: ["--import", loader, path.join(root, "src/mcp-graph/index.ts")],
        cwd: root,
        env,
        stderr: "pipe",
      });

      transport.stderr?.on("data", () => {});
      await client.connect(transport);

      return client;
    },

    cli(args: Record<string, unknown>, name = "context") {
      return spawnSync(
        process.execPath,
        [
          "--import",
          loader,
          path.join(root, "src/mcp-graph/cli/index.ts"),
          JSON.stringify({ name, arguments: args }),
        ],
        { cwd: root, env, encoding: "utf8", timeout: 10_000 },
      );
    },

    close: () => Promise.all(clients.map((client) => client.close())),
  };
}

export function withMcpFixture<T>(
  sources: Record<string, string>,
  run: (fixture: ReturnType<typeof createMcpFixture>) => Promise<T>,
  buildGraph: (
    root: string,
    sources: Record<string, string>,
  ) => FixtureGraph = graphFromSources,
): Promise<T> {
  return withFiles(sources, async (root) => {
    // Индексируем только входные файлы до копирования исходников MCP-сервера.
    const graph = buildGraph(root, sources);
    prepareWorkspace(root);
    const database = publishIndex(root, graph);
    const fixture = createMcpFixture(root, database);

    try {
      return await run(fixture);
    }

    finally {
      await fixture.close();
    }
  });
}

export async function callMcp(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const result = await client.callTool({ name, arguments: args });

  assert.notEqual(
    result.isError,
    true,
    JSON.stringify(result),
  );

  assert.ok(Array.isArray(result.content));

  const text = result.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n");

  assert.doesNotMatch(text, /\0/);

  return text;
}
