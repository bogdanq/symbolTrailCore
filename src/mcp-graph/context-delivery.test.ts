import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { extractFacts } from "../code-index/lang/index.ts";
import { openIndex, writeRepo, type RepoMaps } from "../sqlite/store.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { file } from "./facts-query/fixtures.ts";

type CardCall = {
  tool: string;
  args: Record<string, unknown>;
};

function continuation(text: string): CardCall | undefined {
  const tails = text.split("\n").filter((line) => line.startsWith("page "));

  assert.ok(tails.length <= 1, text);

  if (!tails.length) return undefined;

  const parsed = parseMcpCall(tails[0]!.slice(5));

  assert.ok(!("error" in parsed), tails[0]);

  const query = (parsed.args.queries as Record<string, unknown>[])[0]!;

  assert.match(String(query.more), /^page:3\./);

  return parsed;
}

function delivered(text: string, start: number) {
  const heading = text.match(
    /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+) · (partial|complete)[^\n]*\n/,
  );

  assert.ok(heading, text.slice(0, 500));
  assert.equal(Number(heading[2]), start);

  const shown = Number(heading[3]);
  const remaining = Number(heading[4]);

  assert.ok(shown > 0, text.slice(0, 500));
  assert.equal(heading[5], remaining ? "partial" : "complete");
  assert.equal(Number(heading[1]), start + shown + remaining);

  return {
    text: text.slice(heading[0].length, heading[0].length + shown),
    shown,
    remaining,
  };
}

it(
  "delivers complete context through replayable tails across fresh stdio and CLI processes",
  { timeout: 120_000 },
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-delivery-"));
    const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

    fs.cpSync(
      path.resolve("src"),
      path.join(root, "src"),
      {
        recursive: true,
        filter: (entry) => !entry.endsWith(".test.ts"),
      },
    );

    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );

    fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');

    const markers = Array.from(
      { length: 34 },
      (_, index) => `PAYLOAD_${String(index).padStart(3, "0")}_END`,
    );

    const declarations = markers
      .map((marker, index) => {
        const payload =
          index === 0
            ? "x".repeat(24_000) + "OVERSIZED_LINE_END"
            : "x".repeat(550);

        return `const candidate${index} = '${marker}${payload}';`;
      })
      .join("\n");

    const code = `function candidates() {\n${declarations}\n}`;

    const absolute = path.join(root, "candidates.js");

    fs.writeFileSync(absolute, code);

    const directory = path.join(root, ".SymbolTrail/db/fixture");

    fs.mkdirSync(directory, { recursive: true });

    const maps: RepoMaps = {
      fileMap: {
        "candidates.js": file("candidates.js", { absPath: absolute }),
      },
      factsMap: {
        "candidates.js": { facts: extractFacts(code, "candidates.js").facts },
      },
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const writer = openIndex(path.join(directory, "index.sqlite"));

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );

    env.FILEGRAPH_SET = "fixture";

    const initial: CardCall = {
      tool: "context",
      args: {
        queries: [
          { file: "candidates.js", symbol: "candidates", repo: "fixture" },
        ],
      },
    };

    function cli(call: CardCall) {
      return spawnSync(
        process.execPath,
        [
          "--import",
          loader,
          path.join(root, "src/mcp-graph/cli/index.ts"),
          JSON.stringify({ name: call.tool, arguments: call.args }),
        ],
        { cwd: root, env, encoding: "utf8", timeout: 10_000 },
      );
    }

    async function stdio(call: CardCall, expectedError = false) {
      const client = new Client({ name: "context-delivery", version: "1" });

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
          name: call.tool,
          arguments: call.args,
        });

        assert.equal(
          Boolean(result.isError),
          expectedError,
          JSON.stringify(result),
        );

        assert.ok(Array.isArray(result.content));

        return result.content
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("\n");
      }

      finally {
        await client.close();
      }
    }

    try {
      writeRepo(
        writer,
        "fixture",
        maps,
        { root, at: "first" },
      );

      const first = await stdio(initial);
      const firstTail = continuation(first);

      assert.ok(firstTail, first.slice(0, 500));

      let call: CardCall | undefined = initial;
      let start = 0;
      let combined = "";
      let replies = 0;

      while (call) {
        const result = cli(call);

        assert.equal(
          result.status,
          0,
          result.stderr,
        );

        const text = result.stdout.replace(/\n$/, "");

        assert.equal(await stdio(call), text);
        assert.equal(cli(call).stdout.replace(/\n$/, ""), text);
        assert.ok(text.length <= 16_000, String(text.length));
        assert.doesNotMatch(text, /context limited|source-omitted|truncated/);

        const part = delivered(text, start);

        combined += part.text;
        start += part.shown;
        replies++;

        assert.ok(replies < 20, text.slice(0, 500));

        call = continuation(text);

        assert.equal(Boolean(call), part.remaining > 0);
      }

      assert.ok(replies >= 3, String(replies));
      assert.doesNotMatch(combined, /^selection\b/m);

      for (const marker of markers) {
        assert.equal(
          combined.split(marker).length - 1,
          1,
          marker,
        );
      }

      assert.equal(combined.split("OVERSIZED_LINE_END").length - 1, 1);

      const staleQuery = (
        firstTail.args.queries as Record<string, unknown>[]
      )[0]!;

      const malformedCall: CardCall = {
        tool: "context",
        args: { queries: [{ ...staleQuery, more: "page:3.broken" }] },
      };

      const malformed = cli(malformedCall);

      assert.equal(malformed.status, 1);

      assert.match(
        malformed.stdout,
        /^invalid-input:/,
        malformed.stderr,
      );

      assert.match(
        await stdio(malformedCall, true),
        /Invalid continuation token/,
      );

      fs.writeFileSync(absolute, code.replace(markers[0]!, "CHANGED_PAYLOAD"));

      const sourceChanged = cli(firstTail);

      assert.equal(
        sourceChanged.status,
        0,
        sourceChanged.stderr,
      );

      assert.match(sourceChanged.stdout, /^view-changed:.*\nrestart context/);
      assert.equal(await stdio(firstTail), sourceChanged.stdout.trimEnd());

      fs.writeFileSync(absolute, code);

      writeRepo(
        writer,
        "fixture",
        maps,
        { root, at: "second" },
      );

      const publicationChanged = cli(firstTail);

      assert.equal(
        publicationChanged.status,
        0,
        publicationChanged.stderr,
      );

      assert.match(
        publicationChanged.stdout,
        /^view-changed:.*\nrestart context/,
      );

      assert.equal(await stdio(firstTail), publicationChanged.stdout.trimEnd());
    }

    finally {
      writer.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
