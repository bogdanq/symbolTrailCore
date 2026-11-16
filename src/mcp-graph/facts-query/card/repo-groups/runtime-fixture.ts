import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  openIndex,
  readPublication,
  writeRepo,
} from "../../../../sqlite/store.ts";
import {
  withIntegrationFixture,
  type IntegrationFixture,
} from "./integration-fixture.ts";

export type RuntimeFixture = IntegrationFixture & {
  client: Client;
  root: string;
  env: Record<string, string>;
  call: (
    tool: string,
    args: Record<string, unknown>,
  ) => ReturnType<Client["callTool"]>;
  cli: (
    tool: string,
    args: Record<string, unknown>,
  ) => SpawnSyncReturns<string>;
};

/** Три индексированных Git-репозитория доступны свежим процессам MCP и CLI. */
export function withRuntimeFixture(
  extension: "js" | "ts",
  run: (fixture: RuntimeFixture) => Promise<void>,
): Promise<void> {
  return withIntegrationFixture(
    extension,
    3,
    async (fixture) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "card-repos-runtime-"),
      );

      const loader = path.resolve("node_modules/tsx/dist/loader.mjs");
      const client = new Client({ name: "card-repos-runtime", version: "1" });

      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      );

      env.FILEGRAPH_SET = "fixture";

      try {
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

        const db = openIndex(
          path.join(root, ".SymbolTrail/db/fixture/index.sqlite"),
        );

        const meta = { ...fixture.maps.meta, world: "fixture" };

        try {
          for (const [index, graph] of fixture.maps.graphs.entries()) {
            const repo = graph.repo ?? fixture.names[index];

            if (!repo) throw new Error("Не задано имя тестового репозитория");

            writeRepo(
              db,
              repo,
              {
                fileMap: graph.fileMap,
                factsMap: graph.factsMap,
                gitMap: graph.gitMap ?? {
                  commits: {},
                  blame: {},
                  decl_lines: {},
                  sha_points: {},
                },
                issueMap: graph.issueMap ?? { issues: {}, commit_issue: {} },
                chunkMap: graph.chunkMap ?? { chunks: [] },
                libs: graph.libs,
              },
              { root: graph.meta.root, at: "runtime-grouping" },
            );
          }

          meta.version = readPublication(db);
        }

        finally {
          db.close();
        }

        function createTransport(): StdioClientTransport {
          const transport = new StdioClientTransport({
            command: process.execPath,
            args: [
              "--import",
              loader,
              path.join(root, "src/mcp-graph/index.ts"),
            ],
            cwd: root,
            env,
            stderr: "pipe",
          });

          transport.stderr?.on("data", () => {});

          return transport;
        }

        await client.connect(createTransport());

        await run({
          ...fixture,
          maps: { ...fixture.maps, meta },
          sql: { ...fixture.sql, meta },
          client,
          root,
          env,
          call: async (tool, args) => {
            const connection = new Client({
              name: "card-repos-runtime",
              version: "1",
            });

            const transport = createTransport();

            try {
              await connection.connect(transport);

              return await connection.callTool({ name: tool, arguments: args });
            }

            finally {
              if (transport.pid !== null) process.kill(transport.pid);

              await connection.close();
            }
          },
          cli: (tool, args) =>
            spawnSync(
              process.execPath,
              [
                "--import",
                loader,
                path.join(root, "src/mcp-graph/cli/index.ts"),
                JSON.stringify({ name: tool, arguments: args }),
              ],
              { cwd: root, env, encoding: "utf8", timeout: 10_000 },
            ),
        });
      }

      finally {
        try {
          await client.close();
        }

        finally {
          fs.rmSync(root, { recursive: true, force: true });
        }
      }
    },
    1000,
  );
}
