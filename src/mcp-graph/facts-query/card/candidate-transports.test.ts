/** Новый CLI и stdio открывают сохранённую библиотечную альтернативу из карточки. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openIndex, writeRepo } from "../../../sqlite/store";
import { parseMcpCall } from "../../cli/parse-call";
import { mapsOf } from "./callers/sql-fixture";
import { withCandidateSources } from "./candidate-fixture";
import { candidateMore } from "./shared/candidate-selection";

it(
  "opens a candidate in fresh CLI and stdio processes and rejects a missing choice",
  { timeout: 60_000 },
  async () => {
    await withCandidateSources(async (maps) => {
      const root = maps.meta.root;
      assert.ok(root);
      const directory = path.join(root, ".SymbolTrail/db/app");
      fs.mkdirSync(directory, { recursive: true });
      const writer = openIndex(path.join(directory, "index.sqlite"));

      try {
        writeRepo(
          writer,
          "app",
          { ...mapsOf(maps), libs: maps.libs },
          { root, at: "candidate-transport" },
        );
      }

      finally {
        writer.close();
      }

      fs.cpSync(
        path.resolve("src"),
        path.join(root, "src"),
        { recursive: true, filter: (entry) => !entry.endsWith(".test.ts") },
      );

      fs.symlinkSync(
        path.resolve("node_modules"),
        path.join(root, "node_modules"),
        process.platform === "win32" ? "junction" : "dir",
      );

      fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');

      fs.writeFileSync(
        path.join(root, ".SymbolTrail/index-roots.json"),
        JSON.stringify({
          active: "app",
          db: [{ root: "app", roots: [{ name: "app", path: root }] }],
        }),
      );

      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] =>
            entry[1] !== undefined && !entry[0].startsWith("FILEGRAPH_"),
        ),
      );

      env.FILEGRAPH_SET = "app";
      const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

      function cli(args: Record<string, unknown>): string {
        const result = spawnSync(
          process.execPath,
          [
            "--import",
            loader,
            path.join(root, "src/mcp-graph/cli/index.ts"),
            JSON.stringify({ name: "callers", arguments: { queries: [args] } }),
          ],
          { cwd: root, env, encoding: "utf8", timeout: 20_000 },
        );

        assert.ifError(result.error);

        assert.equal(
          result.status,
          0,
          result.stderr,
        );

        return result.stdout.trim();
      }

      const choices = cli({ file: "entry.ts", symbol: "parse", line: 3 });
      assert.match(choices, /candidates 2 · union · partial/);

      const open = choices
        .split("\n")
        .find((line) => line.trim().startsWith("open callers("));

      assert.ok(open, choices);
      const parsed = parseMcpCall(open.trim().slice(5));
      assert.ok(!("error" in parsed));
      const selection = (parsed.args.queries as Record<string, unknown>[])[0]!;
      const expected = cli(selection);
      assert.match(expected, /source parser@1/);
      assert.match(expected, /callers 0 · 0 files/);
      assert.match(expected, /possible callers 1/);

      const client = new Client({ name: "candidate-targets", version: "1" });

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

        for (const [query, verify] of [
          [selection, (text: string) => assert.equal(text, expected)],
          [
            { ...selection, more: candidateMore({ index: 99 }) },
            (text: string) => assert.match(text, /Candidate target is missing/),
          ],
          [
            { ...selection, more: "candidate:!" },
            (text: string) => assert.match(text, /Invalid candidate selection/),
          ],
        ] as const) {
          const result = await client.callTool({
            name: "callers",
            arguments: { queries: [query] },
          });

          assert.ok(Array.isArray(result.content));

          verify(
            result.content
              .map((block) => (block.type === "text" ? block.text : ""))
              .join("\n"),
          );
        }
      }

      finally {
        await client.close();
      }
    });
  },
);
