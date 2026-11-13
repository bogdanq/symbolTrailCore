import { assertSelection } from "./selection-assertion-fixture.ts";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openIndex, writeRepo, type RepoMaps } from "../sqlite/store";
import { sample, file } from "./facts-query/fixtures";
import { extractFacts } from "../code-index/lang/index.ts";
import { parseMcpCall } from "./cli/parse-call";
import { TOOL_NAMES } from "./dispatch";
import { assertHistoryFindRuntime } from "./batch-runtime/history-find.ts";
import { sourceRanges } from "./source-assertion-fixture.ts";
import {
  decl,
  fact,
  project,
  type FileSpec,
} from "./facts-query/card/fixture.ts";

function deliveryPart(text: string) {
  const heading = text.match(
    /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+) · (partial|complete)[^\n]*\n/,
  );

  if (!heading) return { body: text };

  const shown = Number(heading[3]);
  const remaining = Number(heading[4]);
  const end = heading[0].length + shown;
  const body = text.slice(heading[0].length, end);
  const tail = text.slice(end).replace(/^\n/, "");

  assert.ok(shown > 0, text.slice(0, 500));

  if (!remaining) return { body: body + (tail ? "\n" + tail : "") };

  assert.match(tail, /^page \w+\(.*page:3\./);

  return { body, next: tail.slice(5) };
}

function responseBlocks(text: string): string[] {
  return text.startsWith("[1]\n")
    ? text
        .split(/^\[\d+\]\n/gm)
        .slice(1)
        .map((block) => block.replace(/\n\n$/, ""))
    : [text];
}

function responseText(blocks: string[], batch: boolean): string {
  return batch
    ? blocks.map((block, index) => `[${index + 1}]\n${block}`).join("\n\n")
    : blocks[0]!;
}

it(
  "executes batches through new stdio and CLI processes with isolated SQLite and publication changes",
  { timeout: 180_000 },
  async (context) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "graph-batch-runtime-"));
    const loader = path.resolve("node_modules/tsx/dist/loader.mjs");
    const source = path.resolve("src");

    fs.cpSync(
      source,
      path.join(root, "src"),
      {
        recursive: true,
        filter: (file) => !file.endsWith(".test.ts"),
      },
    );

    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(root, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );

    fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
    const directory = path.join(root, ".SymbolTrail/db/fixture");

    fs.mkdirSync(directory, { recursive: true });
    const graph = sample();

    const boundedSources = {
      "bounded.js": "function bounded(value = 7) {\n  return value + 1;\n}\n",
      "consumer.js":
        "import { bounded } from './bounded.js';\nfunction consumer() {\n  return bounded();\n}\n",
      "paged.js": `function paged(flag) { if (flag) { ${"bounded(); ".repeat(129)}last(); } }\n`,
      "last.js": "function last() { return 99; }\n",
    };

    for (const [id, code] of Object.entries(boundedSources)) {
      const absolute = path.join(root, id);
      const facts = extractFacts(code, id).facts;

      fs.writeFileSync(absolute, code);

      for (const fact of facts) {
        if (fact.role === "call") {
          fact.origin = {
            file: fact.name === "last" ? "last.js" : "bounded.js",
            symbol:
              fact.name === "last"
                ? "last.js///last/function"
                : "bounded.js///bounded/function",
          };
        }
      }

      graph.fileMap[id] = file(id, { absPath: absolute });
      graph.factsMap[id] = { facts };
    }

    const maps: RepoMaps = {
      fileMap: graph.fileMap,
      factsMap: {
        ...graph.factsMap,
        "b.js": {
          facts: Array.from({ length: 90 }, (_, index) => ({
            role: "call",
            name: "foo",
            symbol: `b.js///foo/call${index}`,
            line: index + 1,
            origin: { file: "a.js", symbol: "a.js///foo/function" },
          })),
        },
      },
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    maps.fileMap["many.js"] = file("many.js");
    maps.fileMap["many-consumers.js"] = file("many-consumers.js");

    maps.factsMap["many.js"] = {
      facts: [
        {
          role: "decl",
          name: "foo",
          symbol: "many.js///foo/function",
          declKind: "function",
          line: 1,
        },
      ],
    };

    maps.factsMap["many-consumers.js"] = {
      facts: Array.from({ length: 5000 }, (_, index) => ({
        role: "call",
        name: "foo",
        symbol: "many-consumers.js///foo/call",
        line: index + 1,
        origin: { file: "many.js", symbol: "many.js///foo/function" },
      })),
    };

    const packingTargets = ["packed", "packedOther"].map((name, index) =>
      decl(
        "packing-target.js",
        name,
        index + 1,
      ),
    );

    const packingParent = "packing-uses.js///host/function";

    const packingData = project({
      "packing-target.js": packingTargets,
      "packing-uses.js": [
        decl(
          "packing-uses.js",
          "host",
          1,
        ),
        ...packingTargets.flatMap((target, targetIndex) =>
          Array.from({ length: 3 }, (_, index) => {
            const start = targetIndex * 200 + index * 20 + 10;

            return fact(
              "packing-uses.js",
              "call",
              target.name,
              targetIndex * 10 + index + 2,
              {
                parent: packingParent,
                origin: { file: "packing-target.js", symbol: target.symbol },
                call_start: start,
                call_end: start + 7,
              },
            );
          }),
        ),
      ],
    });

    Object.assign(maps.fileMap, packingData.fileMap);
    Object.assign(maps.factsMap, packingData.factsMap);

    const sameSource = "export function foo() {} export function bar() {}\n";
    fs.writeFileSync(path.join(root, "same.js"), sameSource);

    fs.writeFileSync(
      path.join(root, "same-barrel.js"),
      'export { bar as renamed } from "./same.js";\n',
    );

    const barExport = {
      file: "same.js",
      line: 1,
      offset: sameSource.indexOf("bar"),
    };

    maps.fileMap["same.js"] = file("same.js", {
      absPath: path.join(root, "same.js"),
      exports: {
        foo: { file: "same.js", line: 1, offset: sameSource.indexOf("foo") },
        bar: barExport,
      },
      in: [
        {
          from: "same-barrel.js",
          kind: "reexport",
          specifiers: ["renamed"],
          line: 1,
        },
      ],
    });

    maps.fileMap["same-barrel.js"] = file("same-barrel.js", {
      absPath: path.join(root, "same-barrel.js"),
      exports: { renamed: barExport },
      out: [
        { to: "same.js", kind: "reexport", specifiers: ["renamed"], line: 1 },
      ],
    });

    maps.factsMap["same.js"] = {
      facts: extractFacts(sameSource, "same.js").facts,
    };

    maps.factsMap["same-barrel.js"] = { facts: [] };

    maps.fileMap["shape.js"] = file("shape.js");

    maps.factsMap["shape.js"] = {
      facts: Array.from({ length: 40 }, (_, index) => ({
        role: "call",
        name: "shaped",
        symbol: `shape.js///shaped/call${index}`,
        line: index + 1,
        args: [index < 20 ? "a" : "b"],
        object: "api",
        isNew: false,
      })),
    };

    maps.fileMap["oversized.js"] = file("oversized.js");

    maps.factsMap["oversized.js"] = {
      facts: [
        {
          role: "decl",
          declKind: "function",
          name: "x".repeat(64_000),
          symbol: "oversized.js///huge/function",
          line: 1,
        },
      ],
    };

    const mapFiles: Record<string, FileSpec> = {};

    for (let index = 0; index < 21; index++) {
      const file = `src/area/a${index}.js`;
      const neighbor = `src/neighbor${index}/use.js`;

      const target = decl(
        file,
        `entry${index}`,
        1,
      );

      const origin = { file, symbol: target.symbol };

      mapFiles[file] = {
        facts: [
          target,
          fact(
            file,
            "call",
            target.name,
            2,
            { origin },
          ),
        ],
        exports: [target.name],
        in: [{ from: neighbor, kind: "import", specifiers: [target.name] }],
      };

      mapFiles[neighbor] = {
        facts: [
          fact(
            neighbor,
            "call",
            target.name,
            1,
            { origin },
          ),
        ],
        out: [{ to: file, kind: "import", specifiers: [target.name] }],
      };

      maps.gitMap.blame[file] = [{ start: 1, end: 2, sha: "map-sha" }];
    }

    const mapData = project(mapFiles);
    Object.assign(maps.fileMap, mapData.fileMap);
    Object.assign(maps.factsMap, mapData.factsMap);

    maps.fileMap["src/dead/candidates.js"] = file("src/dead/candidates.js");

    maps.factsMap["src/dead/candidates.js"] = {
      facts: Array.from({ length: 81 }, (_, index) =>
        decl(
          "src/dead/candidates.js",
          "deadCandidate" + index,
          index + 1,
        ),
      ),
    };

    maps.fileMap["src/dead-other.js"] = file("src/dead-other.js");

    maps.factsMap["src/dead-other.js"] = {
      facts: [
        decl(
          "src/dead-other.js",
          "outsideDeadFolder",
          1,
        ),
      ],
    };

    const reviewSources = {
      "review-target.js": "export function reviewTarget() {\n  return 1;\n}\n",
      "review-outside.js": `function reviewOutside() {\n  reviewTarget('${"x".repeat(5000)}');\n  reviewTarget('${"y".repeat(5000)}');\n}\n`,
      "review-large.js": "export function reviewLarge() { return 1; }\n",
    };

    for (const [id, code] of Object.entries(reviewSources)) {
      const absolute = path.join(root, id);
      fs.writeFileSync(absolute, code);
      const facts = extractFacts(code, id).facts;

      for (const fact of facts) {
        if (fact.role === "call") {
          fact.origin = {
            file: "review-target.js",
            symbol: "review-target.js///reviewTarget/function",
          };
        }
      }

      maps.fileMap[id] = file(id, { absPath: absolute });
      maps.factsMap[id] = { facts };
    }

    execFileSync(
      "git",
      ["init"],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["add", "--", ...Object.keys(reviewSources)],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-m",
        "review fixture",
      ],
      { cwd: root, stdio: "ignore" },
    );

    fs.writeFileSync(
      path.join(root, "review-target.js"),
      reviewSources["review-target.js"].replace("1;", "2;"),
    );

    fs.writeFileSync(
      path.join(root, "review-large.js"),
      `export function reviewLarge() { return '${"x".repeat(70_000)}'; }\n`,
    );

    const writer = openIndex(path.join(directory, "index.sqlite"));

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );

    env.FILEGRAPH_SET = "fixture";

    writeRepo(
      writer,
      "fixture",
      maps,
      { root, at: "first" },
    );

    const client = new Client({ name: "batch-runtime", version: "1" });

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", loader, path.join(root, "src/mcp-graph/index.ts")],
      cwd: root,
      env,
      stderr: "pipe",
    });

    transport.stderr?.on("data", () => {});

    async function cardPart(
      name: string,
      args: Record<string, unknown>,
      connection = client,
    ) {
      const result = await connection.callTool({
        name,
        arguments: args,
      });

      assert.notEqual(
        result.isError,
        true,
        JSON.stringify(result),
      );

      assert.ok(Array.isArray(result.content));

      return result.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
    }

    async function collectCard(
      connection: Client,
      name: string,
      args: Record<string, unknown>,
    ) {
      const first = await cardPart(
        name,
        args,
        connection,
      );

      const completed: string[] = [];

      for (const block of responseBlocks(first)) {
        let part = deliveryPart(block);
        let text = part.body;

        while (part.next) {
          const call = parseMcpCall(part.next);

          assert.ok(!("error" in call), part.next);

          part = deliveryPart(
            await cardPart(
              call.tool,
              call.args,
              connection,
            ),
          );

          text += part.body;
        }

        completed.push(text);
      }

      return responseText(completed, first.startsWith("[1]\n"));
    }

    function card(name: string, args: Record<string, unknown>) {
      return collectCard(
        client,
        name,
        args,
      );
    }

    async function freshCard(name: string, args: Record<string, unknown>) {
      const connection = new Client({ name: "batch-runtime", version: "1" });

      const freshTransport = new StdioClientTransport({
        command: process.execPath,
        args: ["--import", loader, path.join(root, "src/mcp-graph/index.ts")],
        cwd: root,
        env,
        stderr: "pipe",
      });

      freshTransport.stderr?.on("data", () => {});

      try {
        await connection.connect(freshTransport);

        return await collectCard(
          connection,
          name,
          args,
        );
      }

      finally {
        if (freshTransport.pid !== null) process.kill(freshTransport.pid);

        await connection.close();
      }
    }

    function cliPart(call: string) {
      return spawnSync(
        process.execPath,
        [
          "--import",
          loader,
          path.join(root, "src/mcp-graph/cli/index.ts"),
          call,
        ],
        { cwd: root, env, encoding: "utf8", timeout: 10_000 },
      );
    }

    function cli(call: string) {
      const result = cliPart(call);

      if (result.status !== 0) return result;

      const first = result.stdout.replace(/\n$/, "");
      const completed: string[] = [];

      for (const block of responseBlocks(first)) {
        let part = deliveryPart(block);
        let text = part.body;

        while (part.next) {
          const next = cliPart(part.next);

          if (next.status !== 0) return next;

          part = deliveryPart(next.stdout.replace(/\n$/, ""));
          text += part.body;
        }

        completed.push(text);
      }

      result.stdout = responseText(completed, first.startsWith("[1]\n")) + "\n";

      return result;
    }

    try {
      await client.connect(transport);
      const catalog = await client.listTools();

      assert.deepEqual(
        catalog.tools.map((tool) => tool.name).sort(),
        [...TOOL_NAMES].sort(),
      );

      for (const tool of catalog.tools) {
        const query = tool.inputSchema.properties?.queries;

        assert.deepEqual(Object.keys(tool.inputSchema.properties ?? {}), [
          "queries",
        ]);

        assert.deepEqual(tool.inputSchema.required, ["queries"]);
        assert.ok(query && typeof query === "object" && "maxItems" in query);
        assert.ok("minItems" in query);
        assert.equal(query.maxItems, 8);
        assert.equal(query.minItems, 1);
        assert.doesNotMatch(JSON.stringify(query), /"view":/);

        if (tool.name === "dead") {
          assert.ok("items" in query);

          const items = query.items as {
            properties: Record<string, unknown>;
            required: string[];
          };

          assert.deepEqual(Object.keys(items.properties).sort(), [
            "more",
            "repo",
            "src",
          ]);

          assert.deepEqual(items.required, ["src"]);
        }
      }

      const preciseArgs = {
        queries: [
          { file: "same.js", symbol: "foo" },
          { file: "same.js", symbol: "bar" },
          { file: "same-barrel.js", symbol: "renamed" },
        ],
      };

      const precise = await card("callers", preciseArgs);
      const preciseParts = precise.split(/^\[\d+\]\n/gm).slice(1);
      assert.match(preciseParts[0], /callers=0/);
      assert.doesNotMatch(preciseParts[0], /same-barrel.js:1.*reexport/);
      assert.match(preciseParts[1], /same-barrel.js:1.*reexport renamed/);
      assert.match(preciseParts[2], /bar same.js:1.*function bar/);
      assert.match(preciseParts[2], /same-barrel.js:1.*reexport renamed/);
      assert.doesNotMatch(precise, /reexports unresolved/);

      const preciseCli = cli(
        JSON.stringify({ name: "callers", arguments: preciseArgs }),
      );

      assert.equal(
        preciseCli.status,
        0,
        preciseCli.stderr,
      );

      assert.equal(preciseCli.stdout.trimEnd(), precise);

      const packingArgs = {
        queries: packingTargets.map((target) => ({
          file: "packing-target.js",
          symbol: target.name,
        })),
      };

      const packed = await card("callers", packingArgs);
      const packedParts = packed.split(/^\[\d+\]\n/gm).slice(1);

      assert.equal(packedParts.length, 2);

      for (const [index, part] of packedParts.entries()) {
        const expected = Array.from({ length: 3 }, (_, offset) => {
          const start = index * 200 + offset * 20 + 10;

          return `${index * 10 + offset + 2}@${start}-${start + 7}`;
        });

        assert.doesNotMatch(part, /^selection\b/m);

        assert.ok(part.includes(expected.join(" ")), part);

        assert.deepEqual(
          [...part.matchAll(/\b\d+@\d+-\d+/g)].map((match) => match[0]),
          expected,
        );

        assert.doesNotMatch(part, /^source |^page /m);
      }

      const packedCli = cli(
        JSON.stringify({ name: "callers", arguments: packingArgs }),
      );

      assert.equal(
        packedCli.status,
        0,
        packedCli.stderr,
      );

      assert.equal(packedCli.stdout.trimEnd(), packed);

      const findQueries = [
        { name: "bounded", file: "paged.js", raw: true },
        {
          file: "same.js",
          line: 1,
          column: sameSource.indexOf("bar") + 1,
          raw: true,
        },
      ];

      const found = await card("find", { queries: findQueries });
      const foundParts = found.split(/^\[\d+\]\n/gm).slice(1);
      assert.match(foundParts[0], /selection\b 0\+40\/129 partial/m);

      assert.match(
        foundParts[1],
        new RegExp(
          "same.js:1:" + (sameSource.indexOf("bar") + 1) + " decl bar",
        ),
      );

      const findPage = foundParts[0]
        .split("\n")
        .find((line) => line.startsWith("page "));

      assert.ok(findPage);
      const findNext = parseMcpCall(findPage.slice(5));
      assert.ok(!("error" in findNext));
      assert.equal(findNext.tool, "find");
      const findRest = await card(findNext.tool, findNext.args);

      assert.doesNotMatch(findRest, /^selection\b/m);

      assert.doesNotMatch(findRest, /^page /m);
      const findCli = cli(findPage.slice(5));

      assert.equal(
        findCli.status,
        0,
        findCli.stderr,
      );

      assert.equal(findCli.stdout.trimEnd(), findRest);

      const columns = [
        ...(foundParts[0] + "\n" + findRest).matchAll(/\b1:(\d+)/g),
      ];

      assert.equal(columns.length, 129);
      assert.equal(new Set(columns.map((match) => match[1])).size, 129);

      const invalidFindArgs = { queries: [{ name: "foo", raw: "true" }] };

      const invalidFind = await client.callTool({
        name: "find",
        arguments: invalidFindArgs,
      });

      assert.equal(invalidFind.isError, true);

      const invalidFindCli = cli(
        JSON.stringify({ name: "find", arguments: invalidFindArgs }),
      );

      assert.equal(invalidFindCli.status, 1);
      assert.match(invalidFindCli.stdout, /^invalid-input:/);

      const mapFirst = await card("map", {
        queries: [{ prefix: "src/area", repo: "fixture" }],
      });

      assert.doesNotMatch(mapFirst, /^selection "inside"/m);

      const mapPages = mapFirst
        .split("\n")
        .filter((line) => line.startsWith("page "));

      assert.equal(mapPages.length, 3);
      const mapNext = parseMcpCall(mapPages[0]!.slice(5));
      assert.ok(!("error" in mapNext));
      const mapRest = await card(mapNext.tool, mapNext.args);

      assert.doesNotMatch(mapRest, /^selection "doors"/m);

      assert.doesNotMatch(
        mapRest,
        /selection ·|neighbors|inside|hotspot|open callers|^\s*page /m,
      );

      const mapPlaces = [
        ...(mapFirst.split("neighbors 20 of")[0] + "\n" + mapRest).matchAll(
          /entry\d+\s+(src\/area\/a\d+\.js):1/g,
        ),
      ].map((match) => match[1]);

      assert.equal(mapPlaces.length, 21);
      assert.equal(new Set(mapPlaces).size, 21);
      const mapCli = cli(mapPages[0]!.slice(5));

      assert.equal(
        mapCli.status,
        0,
        mapCli.stderr,
      );

      assert.equal(mapCli.stdout.trimEnd(), mapRest);
      assert.equal(await card(mapNext.tool, mapNext.args), mapRest);

      const mapAll = await card("map", {
        queries: [{ prefix: "src/area", repo: "fixture", more: "all" }],
      });

      assert.doesNotMatch(mapAll, /^selection\b/m);
      assert.doesNotMatch(mapAll, /^\s*page /m);

      const malformedMap = await client.callTool({
        name: "map",
        arguments: { queries: [{ prefix: "src/area", more: "page:broken" }] },
      });

      assert.equal(malformedMap.isError, true);

      const malformedMapCli = cli(
        'map({ queries: [{ prefix: "src/area", more: "page:broken" }] })',
      );

      assert.equal(malformedMapCli.status, 1);
      assert.match(malformedMapCli.stdout, /^invalid-input:/);

      const shapeQuery = {
        name: "shaped",
        argsCount: 1,
        object: "api",
        isNew: false,
        file: "shape.js",
        repo: "fixture",
      };

      const shapeFirst = await card("shape", { queries: [shapeQuery] });
      assert.match(shapeFirst, /selection\b 0\+32\/40 partial/m);

      const shapePage = shapeFirst
        .split("\n")
        .find((line) => line.startsWith("page "));

      assert.ok(shapePage, shapeFirst);
      assert.equal((shapeFirst.match(/^\s*page /gm) ?? []).length, 1);
      const shapeNext = parseMcpCall(shapePage.slice(5));
      assert.ok(!("error" in shapeNext));
      const shapeRest = await card(shapeNext.tool, shapeNext.args);

      assert.doesNotMatch(shapeRest, /^selection\b/m);

      assert.doesNotMatch(shapeRest, /^\s*page /m);

      const shapeLines = [
        ...(shapeFirst + "\n" + shapeRest).matchAll(/^\s+(\d+(?: \d+)*)$/gm),
      ].flatMap((match) => match[1]!.split(" ").map(Number));

      assert.deepEqual(
        shapeLines.sort((left, right) => left - right),
        Array.from({ length: 40 }, (_, index) => index + 1),
      );

      const shapeCli = cli(shapePage.slice(5));

      assert.equal(
        shapeCli.status,
        0,
        shapeCli.stderr,
      );

      assert.equal(shapeCli.stdout.trimEnd(), shapeRest);
      assert.equal(await card(shapeNext.tool, shapeNext.args), shapeRest);

      const invalidShapeArgs = {
        queries: [{ name: "shaped", more: "page:invalid" }],
      };

      const invalidShape = await client.callTool({
        name: "shape",
        arguments: invalidShapeArgs,
      });

      assert.equal(invalidShape.isError, true);

      const invalidShapeCli = cli(
        JSON.stringify({ name: "shape", arguments: invalidShapeArgs }),
      );

      assert.equal(invalidShapeCli.status, 1);
      assert.match(invalidShapeCli.stdout, /^invalid-input:/);

      const deadTails: string[] = [];

      for (const [query, total] of [
        [{ src: "src/dead/candidates.js", repo: "fixture" }, 81],
        [{ src: "src/dead/", repo: "fixture" }, 81],
      ] as const) {
        const first = await card("dead", { queries: [query] });

        assertSelection(first, { total: total, shown: 80 });

        const tail = first
          .split("\n")
          .find((line) => line.startsWith("page dead("))!;

        assert.ok(tail, first);
        deadTails.push(tail);
        const parsed = parseMcpCall(tail.slice(5));
        assert.ok(!("error" in parsed));
        const rest = await card(parsed.tool, parsed.args);

        assert.doesNotMatch(rest, /^selection\b/m);

        assert.doesNotMatch(rest, /^page /m);
        assert.equal(await card(parsed.tool, parsed.args), rest);
        const cliRest = cli(tail.slice(5));

        assert.equal(
          cliRest.status,
          0,
          cliRest.stderr,
        );

        assert.equal(cliRest.stdout.trimEnd(), rest);

        const full = await card("dead", {
          queries: [{ ...query, more: "all" }],
        });

        assert.doesNotMatch(full, /^selection\b/m);

        const names = [
          ...(first + "\n" + rest).matchAll(/\bdeadCandidate\d+\b/g),
        ].map((match) => match[0]);

        assert.equal(names.length, total);
        assert.equal(new Set(names).size, total);
        assert.doesNotMatch(full, /outsideDeadFolder/);
      }

      const badDead = {
        queries: [{ src: "a.js", more: "page:broken" }],
      };

      assert.equal(
        (await client.callTool({ name: "dead", arguments: badDead })).isError,
        true,
      );

      const badDeadCli = cli(
        JSON.stringify({ name: "dead", arguments: badDead }),
      );

      assert.equal(badDeadCli.status, 1);
      assert.match(badDeadCli.stdout, /^invalid-input:/);

      for (const query of [
        {},
        { src: "" },
        { src: "   " },
        { file: "a.js" },
        { src: "a.js", file: "a.js" },
        { src: "a.js", symbol: "foo" },
      ]) {
        const args = { queries: [query] };

        const rejected = await client.callTool({
          name: "dead",
          arguments: args,
        });

        assert.equal(
          rejected.isError,
          true,
          JSON.stringify(query),
        );

        const rejectedCli = cli(
          JSON.stringify({ name: "dead", arguments: args }),
        );

        assert.equal(
          rejectedCli.status,
          1,
          JSON.stringify(query),
        );

        assert.match(rejectedCli.stdout, /^invalid-input:/);
      }

      const cases: [string, Record<string, unknown>[]][] = [
        [
          "callers",
          [
            { file: "a.js", symbol: "foo" },
            { file: "c.js", symbol: "foo" },
          ],
        ],
        [
          "callees",
          [
            { file: "a.js", symbol: "foo" },
            { file: "c.js", symbol: "foo" },
          ],
        ],
        ["find", [{ name: "foo" }, { name: "missing" }]],
        ["shape", [{ name: "foo", argsCount: 0 }, { name: "missing" }]],
        ["map", [{ prefix: "a" }, { prefix: "missing" }]],
        ["dead", [{ src: "a.js" }, { src: "c.js" }]],
        ["cycles", [{}, { scope: "repo" }]],
        ["review", [{ files: ["missing.js"] }, { files: ["other.js"] }]],
      ];

      for (const [tool, queries] of cases) {
        const result = await card(tool, { queries });

        const cliBatch = cli(
          JSON.stringify({ name: tool, arguments: { queries } }),
        );

        assert.equal(
          cliBatch.status,
          0,
          cliBatch.stderr,
        );

        assert.equal(cliBatch.stdout.trimEnd(), result);

        const blocks = result.split(/^\[\d+\]\n/gm).slice(1);

        for (const [index, query] of queries.entries()) {
          assert.equal(
            blocks[index].replace(/\n\n$/, ""),
            await card(tool, { queries: [query] }),
            tool,
          );
        }
      }

      const pagedArgs = { queries: [{ file: "paged.js", symbol: "paged" }] };
      const firstCallees = await card("callees", pagedArgs);
      assert.match(firstCallees, /selection\b 0\+100\/130 partial/m);

      assert.deepEqual(sourceRanges(firstCallees, "paged.js"), [
        "source paged.js:1-1",
      ]);

      assert.match(firstCallees, /if \(flag\)/);
      assert.match(firstCallees, /bounded function bounded\.js:1-3/);

      const calleePage = firstCallees
        .split("\n")
        .find((line) => line.startsWith("page "));

      assert.ok(calleePage, firstCallees);

      const parsedCalleePage = parseMcpCall(calleePage.slice(5));
      assert.ok(!("error" in parsedCalleePage));

      const remainingCallees = await card(
        parsedCalleePage.tool,
        parsedCalleePage.args,
      );

      assert.doesNotMatch(remainingCallees, /^selection\b/m);

      assert.match(remainingCallees, /definitions=2.*new=1.*prior=1/);
      assert.match(remainingCallees, /last function last\.js:1/);

      assert.deepEqual(sourceRanges(remainingCallees, "last.js"), [
        "source last.js:1-1",
      ]);

      assert.doesNotMatch(
        remainingCallees,
        /bounded function|^source (?:paged|bounded)\.js|^page /m,
      );

      assert.doesNotMatch(remainingCallees, /if \(flag\)/);

      const remainingCalleesCli = cli(calleePage.slice(5));

      assert.equal(
        remainingCalleesCli.status,
        0,
        remainingCalleesCli.stderr,
      );

      assert.equal(remainingCalleesCli.stdout.trimEnd(), remainingCallees);

      const sourceArgs = {
        queries: [
          { file: "consumer.js", symbol: "consumer" },
          { file: "consumer.js", symbol: "consumer" },
        ],
      };

      const bounded = await freshCard("callees", sourceArgs);

      assert.match(bounded, /consumer\.js:2:10-4/);

      assert.match(bounded, /1 import \{ bounded \} from '\.\/bounded\.js';/);

      assert.deepEqual(sourceRanges(bounded, "bounded.js"), [
        "source bounded.js:1-3",
      ]);

      assert.equal((bounded.match(/return bounded\(\);/g) ?? []).length, 1);

      for (const [index, block] of responseBlocks(bounded).entries()) {
        assert.deepEqual(
          sourceRanges(block, "consumer.js"),
          index === 0 ? ["source consumer.js:1-4"] : [],
        );

        assert.equal(
          (block.match(/^\[SOURCE\] consumer\.js$/gm) ?? []).length,
          1,
        );

        assert.equal(
          (block.match(/return bounded\(\);/g) ?? []).length,
          index === 0 ? 1 : 0,
        );

        if (index === 1)
          assert.match(
            block,
            /\[SOURCE\] consumer\.js\n context already delivered 1-4/,
          );
      }

      const boundedCli = cli(
        JSON.stringify({ name: "callees", arguments: sourceArgs }),
      );

      assert.equal(
        boundedCli.status,
        0,
        boundedCli.stderr,
      );

      assert.equal(boundedCli.stdout.trimEnd(), bounded);

      const queries = [
        { file: "c.js", symbol: "foo" },
        { file: "many.js", symbol: "foo" },
        { file: "many.js", symbol: "foo" },
      ];

      const batch = await cardPart("callers", { queries });
      const selections = batch.split(/^\[\d+\]\n/gm).slice(1);

      assert.doesNotMatch(selections[0], /^page /m);
      assert.match(selections[1], /^page callers/m);
      assert.match(selections[2], /^page callers/m);

      const page = batch.split("\n").find((line) => line.startsWith("page "));

      assert.ok(page, batch);
      const parsed = parseMcpCall(page.slice(5));

      assert.ok(!("error" in parsed));
      const selection = (parsed.args.queries as Record<string, unknown>[])[0];

      assert.equal(selection.file, "many.js");
      assert.ok(!("view" in selection));
      assert.match(String(selection.more), /^page:3\./);

      const rejectedView = await client.callTool({
        name: "callers",
        arguments: {
          queries: [{ file: "many.js", symbol: "foo", view: "old" }],
        },
      });

      assert.equal(rejectedView.isError, true);

      const rejectedViewCli = cli(
        'callers({ queries: [{ file: "many.js", symbol: "foo", view: "old" }] })',
      );

      assert.equal(rejectedViewCli.status, 1);
      assert.match(rejectedViewCli.stdout, /^invalid-input:/);

      const rejectedCursor = await client.callTool({
        name: "callers",
        arguments: {
          queries: [{ file: "many.js", symbol: "foo", more: "page:1.old" }],
        },
      });

      assert.equal(rejectedCursor.isError, true);

      const rejectedCursorCli = cli(
        'callers({ queries: [{ file: "many.js", symbol: "foo", more: "page:1.old" }] })',
      );

      assert.equal(rejectedCursorCli.status, 1);
      assert.match(rejectedCursorCli.stdout, /Unsupported continuation format/);
      const remaining = await card(parsed.tool, parsed.args);

      assert.doesNotMatch(remaining, /view-changed/);

      assert.equal(
        deliveryPart(selections[1]!).body + remaining,
        await card("callers", { queries: [queries[1]!] }),
      );

      const cliPage = cli(
        JSON.stringify({ name: parsed.tool, arguments: parsed.args }),
      );

      assert.equal(
        cliPage.status,
        0,
        cliPage.stderr,
      );

      assert.equal(cliPage.stdout.trimEnd(), remaining);

      const badPage = await client.callTool({
        name: "callers",
        arguments: { queries: [{ ...selection, more: "page:broken" }] },
      });

      assert.equal(badPage.isError, true);

      const oversizedArgs = { queries: [{ file: "oversized.js" }] };

      const oversized = await client.callTool({
        name: "callers",
        arguments: oversizedArgs,
      });

      assert.notEqual(oversized.isError, true);

      const oversizedCli = cli(
        JSON.stringify({ name: "callers", arguments: oversizedArgs }),
      );

      assert.equal(oversizedCli.status, 0);
      assert.match(oversizedCli.stdout, /^oversized\.js decls=1/m);

      assert.ok(
        oversizedCli.stdout.includes(" 1 " + "x".repeat(64_000) + " function"),
      );

      assert.doesNotMatch(oversizedCli.stdout, /^addresses-only:/);
      assert.doesNotMatch(oversizedCli.stdout, /^selection\b/m);
      assert.doesNotMatch(oversizedCli.stdout, /^page /m);

      const unsupported = await client.callTool({
        name: "cycles",
        arguments: { queries: [{ more: "all" }] },
      });

      assert.equal(unsupported.isError, true);
      const unsupportedCli = cli('cycles({ queries: [{ more: "all" }] })');
      assert.equal(unsupportedCli.status, 1);
      assert.match(unsupportedCli.stdout, /^invalid-input:/);

      const invalidMap = await client.callTool({
        name: "map",
        arguments: { queries: [{ prefix: "a", more: "unknown" }] },
      });

      assert.equal(invalidMap.isError, true);

      const cliResult = cli(
        JSON.stringify({ name: "callers", arguments: { queries } }),
      );

      assert.equal(
        cliResult.status,
        0,
        cliResult.stderr,
      );

      assert.equal(
        cliResult.stdout.trimEnd(),
        await card("callers", { queries }),
      );

      assert.equal(
        cliPart(
          JSON.stringify({ name: "callers", arguments: { queries } }),
        ).stdout.trimEnd(),
        batch,
      );

      const callSyntax = cli(
        'find({ queries: [{ name: "missing" }, { name: "alsoMissing" }] })',
      );

      assert.equal(
        callSyntax.status,
        0,
        callSyntax.stderr,
      );

      assert.match(callSyntax.stdout, /^\[1\]$/m);
      assert.match(callSyntax.stdout, /^\[2\]$/m);

      for (const args of [
        { file: "a.js", symbol: "foo" },
        { queries: [] },
        { queries: [{ file: "a.js", symbol: "foo" }, { file: "a.js" }] },
        { file: "a.js", queries },
      ]) {
        const rejected = await client.callTool({
          name: "callees",
          arguments: args,
        });

        assert.equal(rejected.isError, true);

        const result = cli(
          JSON.stringify({ name: "callees", arguments: args }),
        );

        assert.equal(result.status, 1);
        assert.match(result.stdout, /^invalid-input:/);
        assert.doesNotMatch(result.stdout, /^\[\d+\]$/m);
      }

      if (process.env.GRAPH_BATCH_BENCHMARK === "1") {
        const goals = [
          ...queries,
          { file: "a.js" },
          { file: "b.js" },
          { file: "c.js" },
          { file: "missing.js" },
          { file: "a.js", symbol: "missing" },
          { file: "b.js", symbol: "foo" },
        ];

        const timings: Record<string, number[]> = {
          serial: [],
          parallel: [],
          batch: [],
        };

        const modes = Object.keys(timings);
        const rounds = 20;

        for (let round = 0; round < rounds; round++) {
          for (let offset = 0; offset < modes.length; offset++) {
            const mode = modes[(round + offset) % modes.length];
            const start = performance.now();

            if (mode === "batch") {
              await card("callers", { queries: goals });
            }

            else if (mode === "parallel") {
              await Promise.all(
                goals.map((goal) => card("callers", { queries: [goal] })),
              );
            }

            else {
              for (const goal of goals)
                await card("callers", { queries: [goal] });
            }

            timings[mode].push(performance.now() - start);
          }
        }

        const batchText = await card("callers", { queries: goals });

        const singleText = await Promise.all(
          goals.map((goal) => card("callers", { queries: [goal] })),
        );

        context.diagnostic(
          JSON.stringify({
            benchmark: "warm stdio; 8 callers goals; rotated mode order",
            rounds,
            milliseconds: Object.fromEntries(
              Object.entries(timings).map(([mode, values]) => {
                const sorted = [...values].sort((left, right) => left - right);

                return [
                  mode,
                  {
                    median: sorted[Math.floor(sorted.length / 2)],
                    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
                  },
                ];
              }),
            ),
            responseBytes: {
              single: singleText.reduce(
                (size, text) => size + Buffer.byteLength(text),
                0,
              ),
              batch: Buffer.byteLength(batchText),
            },
            requestsPerRound: {
              serial: goals.length,
              parallel: goals.length,
              batch: 1,
            },
          }),
        );
      }

      writeRepo(
        writer,
        "fixture",
        maps,
        { root, at: "second" },
      );

      const staleShape = await card(shapeNext.tool, shapeNext.args);
      assert.match(staleShape, /^view-changed:.*\nrestart shape/);
      const staleShapeCli = cli(shapePage.slice(5));
      assert.equal(staleShapeCli.status, 0);
      assert.equal(staleShapeCli.stdout.trimEnd(), staleShape);

      const staleMap = await card(mapNext.tool, mapNext.args);
      assert.match(staleMap, /^view-changed:.*\nrestart map/);
      const staleMapCli = cli(mapPages[0]!.slice(5));
      assert.equal(staleMapCli.status, 0);
      assert.equal(staleMapCli.stdout.trimEnd(), staleMap);

      for (const tail of deadTails) {
        const parsed = parseMcpCall(tail.slice(5));
        assert.ok(!("error" in parsed));
        const changed = await card(parsed.tool, parsed.args);
        assert.match(changed, /^view-changed:.*\nrestart dead/);
        const changedCli = cli(tail.slice(5));
        assert.equal(changedCli.status, 0);
        assert.equal(changedCli.stdout.trimEnd(), changed);
      }

      const stale = await card("callers", {
        queries: [selection, queries[0]],
      });

      assert.match(stale, /view-changed:.*\nrestart callers/);
      assert.match(stale, /^\[2\]$/m);
      assert.match(stale, /foo c\.js:1/);
      assert.match(stale, /restart callers\(\{ queries:/);

      const restartLine = stale
        .split("\n")
        .find((line) => line.startsWith("restart "));

      assert.ok(restartLine);
      const restart = parseMcpCall(restartLine.slice("restart ".length));

      assert.ok(!("error" in restart));

      assert.doesNotMatch(
        await card(restart.tool, restart.args),
        /^view-changed:/,
      );

      assert.match(
        await card("review", { queries: [{ files: ["missing.js"] }] }),
        /missing.js not-indexed/,
      );

      const reviewArgs = {
        queries: [
          { files: ["review-target.js"] },
          { files: ["review-target.js", "review-outside.js"] },
        ],
      };

      const reviewText = await card("review", reviewArgs);
      const reviewBlocks = reviewText.split(/^\[\d+\]\n/gm).slice(1);
      assert.match(reviewBlocks[0]!, /2:3\b/);
      assert.match(reviewBlocks[0]!, /3:3\b/);
      assert.doesNotMatch(reviewBlocks[0]!, /^context omitted /m);
      assert.ok(reviewBlocks[0]!.includes("x".repeat(5000)));
      assert.ok(reviewBlocks[0]!.includes("y".repeat(5000)));
      assert.doesNotMatch(reviewText, /^page |^source-omitted /m);
      assert.match(reviewBlocks[1]!, /review-outside\.js no-diff/);

      assert.doesNotMatch(
        reviewBlocks[1]!,
        /^reviewTarget\s+review-target\.js:/m,
      );

      const reviewCli = cli(
        JSON.stringify({ name: "review", arguments: reviewArgs }),
      );

      assert.equal(
        reviewCli.status,
        0,
        reviewCli.stderr,
      );

      assert.equal(reviewCli.stdout.trimEnd(), reviewText);

      const largeReviewArgs = { queries: [{ files: ["review-large.js"] }] };

      const largeReview = await client.callTool({
        name: "review",
        arguments: largeReviewArgs,
      });

      assert.notEqual(largeReview.isError, true);

      const largeReviewCli = cli(
        JSON.stringify({ name: "review", arguments: largeReviewArgs }),
      );

      assert.equal(
        largeReviewCli.status,
        0,
        largeReviewCli.stderr,
      );

      assert.ok(largeReviewCli.stdout.includes("x".repeat(70_000)));

      assert.equal(
        largeReviewCli.stdout.trimEnd(),
        await card("review", largeReviewArgs),
      );

      const badReviewArgs = {
        queries: [{ files: ["review-target.js"], more: "all" }],
      };

      assert.equal(
        (await client.callTool({ name: "review", arguments: badReviewArgs }))
          .isError,
        true,
      );

      assert.equal(
        cli(JSON.stringify({ name: "review", arguments: badReviewArgs }))
          .status,
        1,
      );

      const driver = path.join(root, "snapshot.mjs");

      const changed = {
        ...maps,
        factsMap: { ...maps.factsMap, "b.js": { facts: [] } },
      };

      fs.writeFileSync(
        driver,
        `
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { runCardToolLoaded } from ${JSON.stringify(pathToFileURL(path.join(root, "src/mcp-graph/dispatch.ts")).href)};
import { openIndex, writeRepo } from ${JSON.stringify(pathToFileURL(path.join(root, "src/sqlite/store.ts")).href)};

const writer = openIndex(
  ${JSON.stringify(path.join(directory, "index.sqlite"))},
);

const changed = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const original = fs.readFileSync;
let switched = false;

fs.readFileSync = function(file, ...args) {
  if (!switched && String(file).startsWith("/proj/")) {
    switched = true;
    writeRepo(
      writer,
      "fixture",
      changed,
      { root: "/proj", at: "during-batch" },
    );
  }

  return original.call(
    this,
    file,
    ...args,
  );
};

syncBuiltinESMExports();

try {
  const query = { file: "a.js", symbol: "foo" };
  const result = await runCardToolLoaded("callers", {
    queries: [query, query],
  });

  assert.equal(typeof result, "string");
  assert.equal(switched, true);
  assert.equal(
    (result.match(/callers=91/g) ?? []).length,
    2,
    result,
  );

  const next = await runCardToolLoaded("callers", { queries: [query] });

  assert.match(next, /callers=1/);
}

finally {
  fs.readFileSync = original;
  syncBuiltinESMExports();
  writer.close();
}

`,
      );

      const changedFile = path.join(root, "changed.json");

      fs.writeFileSync(changedFile, JSON.stringify(changed));

      const snapshot = spawnSync(
        process.execPath,
        ["--import", loader, driver, changedFile],
        { cwd: root, env, encoding: "utf8", timeout: 10_000 },
      );

      assert.equal(
        snapshot.status,
        0,
        snapshot.stderr,
      );

      const unknown = await client.callTool({
        name: "__unsupported__",
        arguments: {},
      });

      assert.equal(unknown.isError, true);

      fs.renameSync(
        path.join(root, ".git"),
        path.join(root, ".git-unavailable"),
      );

      const failedReviewArgs = { queries: [{ files: ["review-target.js"] }] };

      assert.equal(
        (await client.callTool({ name: "review", arguments: failedReviewArgs }))
          .isError,
        true,
      );

      const failedReviewCli = cli(
        JSON.stringify({ name: "review", arguments: failedReviewArgs }),
      );

      assert.equal(failedReviewCli.status, 1);
      assert.match(failedReviewCli.stdout, /^review-error:/);

      await assertHistoryFindRuntime({ writer, root, card, cli });

      env.FILEGRAPH_SET = "missing";
      const missingCli = cli("cycles({ queries: [{}] })");

      assert.equal(missingCli.status, 1);
      assert.match(missingCli.stdout, /missing.*index.sqlite/);

      const missingClient = new Client({
        name: "batch-missing-index",
        version: "1",
      });

      const missingTransport = new StdioClientTransport({
        command: process.execPath,
        args: ["--import", loader, path.join(root, "src/mcp-graph/index.ts")],
        cwd: root,
        env,
        stderr: "pipe",
      });

      missingTransport.stderr?.on("data", () => {});

      try {
        await missingClient.connect(missingTransport);

        const missing = await missingClient.callTool({
          name: "cycles",
          arguments: { queries: [{}] },
        });

        assert.equal(missing.isError, true);
      }

      finally {
        await missingClient.close();
      }
    }

    finally {
      await client.close();
      writer.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
