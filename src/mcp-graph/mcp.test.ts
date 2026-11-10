import { it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import * as fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { hasVectorSearch, openIndex, writeRepo } from "../sqlite/store.ts";
import type { RepoMaps } from "../sqlite/store.ts";
import { decl, project } from "./facts-query/card/fixture.ts";

const names = [
  "callers",
  "callees",
  "find",
  "shape",
  "cycles",
  "dead",
  "review",
  "map",
];

it("publishes exactly eight text cards through a new stdio server", async () => {
  const client = new Client({ name: "card-catalog-check", version: "1" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      path.resolve("node_modules/tsx/dist/loader.mjs"),
      path.resolve("src/mcp-graph/index.ts"),
    ],
    stderr: "pipe",
  });

  transport.stderr?.on("data", () => {});

  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.name, "SymbolTrail");

    const result = await client.listTools();

    assert.deepEqual(
      result.tools.map((tool) => tool.name).sort(),
      [...names].sort(),
    );
  }

  finally {
    await client.close();
  }
});

it("CLI help lists the same eight cards and a supported example", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      path.resolve("node_modules/tsx/dist/loader.mjs"),
      path.resolve("src/mcp-graph/cli/index.ts"),
      "--help",
    ],
    { encoding: "utf8", timeout: 30_000 },
  );

  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /SymbolTrail MCP CLI/);
  assert(result.stderr.includes(`Tools: ${names.join(", ")}.`));

  assert.match(
    result.stderr,
    /callees\(\{ queries: \[\{ file: "a\.js", symbol: "foo" \}\] \}\)/,
  );
});

it(
  "keeps find phrase search vector-only through new stdio and CLI processes",
  { timeout: 30_000 },
  async (context) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "find-vector-runtime-"));
    const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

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

    // Детерминированный embed проверяет транспорт без загрузки модели и сети.
    fs.writeFileSync(
      path.join(root, "src/code-index/chunk/embed.ts"),
      `export const EMBED_DIM = 768;
export const CHUNK_TEXT_LIMIT = 4096;
export const BGE_QUERY_PREFIX = "";
export type EmbedOpts = { query?: boolean };

export async function embed(): Promise<number[]> {
  return Array.from({ length: EMBED_DIM }, (_, index) => Number(index === 0));
}
`,
    );

    const db = openIndex(
      path.join(root, ".SymbolTrail/db/fixture/index.sqlite"),
    );

    const vectorSearch = hasVectorSearch(db);

    for (const repo of ["lexical", "vector"]) {
      const name = repo === "lexical" ? "transportNeedle" : "unrelatedName";

      const target = decl(
        "entry.ts",
        name,
        1,
      );

      const graph = project({ "entry.ts": [target] }, root);

      const text =
        repo === "lexical" ? "transport needle" : "completely unrelated body";

      const maps: RepoMaps = {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: {
          chunks: [
            {
              file: "entry.ts",
              symbol: target.symbol,
              line: 1,
              span_start: 0,
              span_end: text.length,
              text,
              ...(repo === "vector"
                ? {
                    embedding: Array.from({ length: 768 }, (_, index) =>
                      Number(index === 0),
                    ),
                  }
                : {}),
            },
          ],
        },
      };

      writeRepo(
        db,
        repo,
        maps,
        { root, at: "fixture" },
      );
    }

    db.close();

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );

    env.FILEGRAPH_SET = "fixture";
    const client = new Client({ name: "find-vector-runtime", version: "1" });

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

      const queries = [
        { q: "transport needle", repo: "lexical", raw: true },
        { name: "transportNeedle", repo: "lexical", raw: true },
        ...(vectorSearch
          ? [{ q: "transport needle", repo: "vector", raw: true }]
          : []),
      ];

      if (!vectorSearch)
        context.diagnostic("sqlite-vec unavailable: vector hit omitted");

      for (const query of queries) {
        const args = { queries: [query] };
        const result = await client.callTool({ name: "find", arguments: args });

        assert.notEqual(
          result.isError,
          true,
          JSON.stringify(result),
        );

        assert.ok(Array.isArray(result.content));

        const text = result.content
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("\n");

        if ("q" in query && query.repo === "lexical") {
          assert.equal(text, "no-semantic");
        }

        else {
          assert.match(text, /^points 1 · 1 files/m);
          assert.match(text, /entry\.ts/);

          assert.match(
            text,
            query.repo === "vector" ? /unrelatedName/ : /transportNeedle/,
          );
        }

        const cli = spawnSync(
          process.execPath,
          [
            "--import",
            loader,
            path.join(root, "src/mcp-graph/cli/index.ts"),
            `find(${JSON.stringify(args)})`,
          ],
          { cwd: root, env, encoding: "utf8", timeout: 10_000 },
        );

        assert.equal(cli.error, undefined);

        assert.equal(
          cli.status,
          0,
          cli.stderr,
        );

        assert.equal(cli.stdout.trimEnd(), text);
      }
    }

    finally {
      await client.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
