import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { execFileSync } from "node:child_process";
import { it, mock } from "node:test";
import { runCardTool, runCardToolLoaded, type ToolName } from "../../dispatch";
import { parseMcpCall } from "../../cli/parse-call";
import { graphFromMaps, indexFromMaps } from "../../load";
import { answerView } from "../../answer-context";
import { sample } from "../fixtures";
import { decl, fact, project, withFiles } from "./fixture";
import { setCardLimits } from "./shared/limits";
import { readContinuation } from "./shared/continuation.ts";
import { openIndex, readFileSkeleton, writeRepo } from "../../../sqlite/store";

function bodies(text: string): string[] {
  return text
    .split(/^\[\d+\]\n/gm)
    .slice(1)
    .map((block) => block.replace(/\n\n$/, ""));
}

it("preserves each card, input order, duplicates and empty targets for all eight methods", async () => {
  const graph = sample();
  graph.meta.version = "batch-v1";

  const cases: [ToolName, Record<string, unknown>[]][] = [
    [
      "callers",
      [
        { file: "a.js", symbol: "foo" },
        { file: "missing.js" },
        { file: "a.js", symbol: "foo" },
      ],
    ],
    [
      "callees",
      [
        { file: "a.js", symbol: "foo" },
        { file: "c.js", symbol: "foo" },
      ],
    ],
    ["find", [{ name: "foo" }, { name: "missing" }, { q: "" }]],
    [
      "shape",
      [
        { name: "foo", argsCount: 0, isNew: false },
        { name: "missing", object: "x" },
      ],
    ],
    ["map", [{ prefix: "a" }, { prefix: "missing" }, { q: "" }]],
    ["dead", [{ file: "a.js", symbol: "foo" }, {}]],
    ["cycles", [{}, { file: "a.js" }, { scope: "repo" }]],
    ["review", [{ files: ["missing.js"] }, { files: ["other.js"] }]],
  ];

  for (const [tool, queries] of cases) {
    const expected: string[] = [];

    for (const query of queries)
      expected.push(
        await runCardTool(
          graph,
          tool,
          { queries: [query] },
        ),
      );

    const result = await runCardTool(
      graph,
      tool,
      { queries },
    );

    assert.deepEqual(
      bodies(result),
      expected,
      tool,
    );

    assert.equal((result.match(/^\[\d+\]$/gm) ?? []).length, queries.length);
  }

  const empty = await runCardTool(
    graph,
    "find",
    { queries: [{ name: "one" }, { name: "two" }] },
  );

  assert.match(empty, /^\[1\]\nno-name\n\n\[2\]\nno-name$/);
});

it("validates the entire batch before loading or reading the graph", async () => {
  const invalid: [ToolName, Record<string, unknown>, RegExp][] = [
    ["find", { name: "foo" }, /queries/],
    ["find", { queries: [] }, /queries/],
    [
      "find",
      { queries: Array.from({ length: 9 }, () => ({ name: "foo" })) },
      /queries/,
    ],
    ["find", { queries: null }, /queries/],
    ["find", { queries: [{ name: "foo" }, null] }, /queries\[1\]/],
    [
      "callees",
      { queries: [{ file: "a.js", symbol: "foo" }, { file: "a.js" }] },
      /queries\[1\]\.symbol/,
    ],
    [
      "find",
      { queries: [{ name: "foo" }, { name: 42 }] },
      /queries\[1\]\.name/,
    ],
    ["find", { queries: [{ queries: [{ name: "foo" }] }] }, /queries\[0\]/],
    ["find", { queries: [{ name: "foo", typo: true }] }, /queries\[0\]/],
    ["find", { queries: [{ name: "foo" }], repo: "one" }, /Unrecognized key/],
    ["find", { queries: [{ name: "foo" }], name: "bar" }, /Unrecognized key/],
    ["map", { queries: [{ prefix: "a" }, {}] }, /queries\[1\]/],
    ["map", { queries: [{ prefix: "   " }] }, /queries\[0\]/],
    [
      "shape",
      { queries: [{ name: "foo", argsCount: -1 }] },
      /queries\[0\]\.argsCount/,
    ],
    [
      "callers",
      { queries: [{ file: "a.js", line: 1.5 }] },
      /queries\[0\]\.line/,
    ],
    ["cycles", { queries: [{ scope: "invalid" }] }, /queries\[0\]\.scope/],
    ["review", { queries: [{ files: [] }] }, /queries\[0\]\.files/],
    ["review", { queries: [{ files: ["a.js", null] }] }, /files\[1\]/],
  ];

  const graph = sample();

  const guarded = new Proxy(graph, {
    get() {
      throw Error("graph read before validation");
    },
  });

  for (const [tool, args, expected] of invalid) {
    const result = await runCardTool(
      guarded,
      tool,
      args,
    );

    assert.match(result, /^invalid-input:/);
    assert.match(result, expected);
    assert.equal(await runCardToolLoaded(tool, args), result);
  }

  assert.match(
    await runCardTool(
      graph,
      "find",
      { queries: Array.from({ length: 8 }, () => ({ name: "missing" })) },
    ),
    /^\[1\]/,
  );
});

it("continues one block independently and binds its cursor to the query and publication", async () => {
  const graph = sample();
  graph.meta.version = "v1";
  setCardLimits(graph, { CALLERS_LIST: 1 });

  const queries = [
    { file: "a.js", symbol: "foo" },
    { file: "c.js", symbol: "foo" },
  ];

  const result = await runCardTool(
    graph,
    "callers",
    { queries },
  );

  const page = result.split("\n").find((line) => line.startsWith("page "));

  assert.ok(page, result);
  const parsed = parseMcpCall(page.slice(5));

  assert.ok(!("error" in parsed));
  const selection = (parsed.args.queries as Record<string, unknown>[])[0];

  assert.equal(selection.file, "a.js");

  assert.ok(!("view" in selection));

  assert.equal(
    readContinuation(String(selection.more))?.query,
    answerView(
      graph,
      "callers",
      queries[0],
    ),
  );

  const continued = await runCardTool(
    graph,
    parsed.tool,
    parsed.args,
  );

  const batch = await runCardTool(
    graph,
    parsed.tool,
    { queries: [selection, queries[1]] },
  );

  assert.equal(bodies(batch)[0], continued);
  assert.doesNotMatch(continued, /^\[\d+\]$/m);
  graph.meta.version = "v2";

  const changed = await runCardTool(
    graph,
    parsed.tool,
    { queries: [selection, queries[1]] },
  );

  const blocks = bodies(changed);

  assert.match(blocks[0], /^view-changed:.*\nrestart callers/);
  assert.match(blocks[0], /restart callers\(\{ queries:/);

  assert.equal(
    blocks[1],
    await runCardTool(
      graph,
      "callers",
      { queries: [queries[1]] },
    ),
  );

  const restart = parseMcpCall(
    blocks[0].split("\n")[1].slice("restart ".length),
  );

  assert.ok(!("error" in restart));

  assert.doesNotMatch(
    await runCardTool(
      graph,
      restart.tool,
      restart.args,
    ),
    /^view-changed:/,
  );
});

it("keeps aliases, methods and identical file ids separate across repositories in maps and SQL", async () => {
  const caller = decl(
    "a.js",
    "foo",
    1,
  );

  const method = decl(
    "b.js",
    "bar",
    1,
    { declKind: "method", inClass: "C" },
  );

  const one = project({
    "a.js": [
      caller,
      fact(
        "a.js",
        "call",
        "alias",
        2,
        {
          parent: caller.symbol,
          origin: { repo: "one", file: "b.js", symbol: method.symbol },
        },
      ),
    ],
    "b.js": [method],
  });

  const two = project({
    "a.js": [
      caller,
      fact(
        "a.js",
        "call",
        "bar",
        3,
        {
          parent: caller.symbol,
          origin: { repo: "two", file: "b.js", symbol: method.symbol },
        },
      ),
    ],
    "b.js": [method],
  });

  one.repo = "one";
  two.repo = "two";
  const db = openIndex(":memory:");

  try {
    const graphs = [one, two];

    const sql = graphs.map((graph) => {
      writeRepo(
        db,
        graph.repo!,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root: graph.meta.root, at: "fixture" },
      );

      const loaded = graphFromMaps(
        readFileSkeleton(db, graph.repo!),
        {},
        graph.meta,
        { repo: graph.repo },
      );

      loaded.sql = { db, repo: graph.repo! };

      return loaded;
    });

    const meta = { root: "/proj", version: "v1" };
    const maps = indexFromMaps(graphs, meta);
    const index = indexFromMaps(sql, meta);
    index.db = db;

    const queries = ["one", "two"].map((repo) => ({
      file: "a.js",
      symbol: "foo",
      repo,
    }));

    const text = await runCardTool(
      index,
      "callees",
      { queries },
    );

    assert.equal(
      text,
      await runCardTool(
        maps,
        "callees",
        { queries },
      ),
    );

    const blocks = bodies(text);

    assert.match(blocks[0], /bar method b\.js:1/);
    assert.match(blocks[0], /via alias/);
    assert.doesNotMatch(blocks[1], /alias/);
    assert.match(text, /^\[1\]$/m);
    assert.match(text, /^\[2\]$/m);

    const cases: [ToolName, Record<string, unknown>][] = [
      ["callers", { file: "b.js", symbol: "bar" }],
      ["find", { name: "foo" }],
      ["shape", { name: "bar" }],
      ["map", { prefix: "a" }],
      ["dead", { file: "a.js", symbol: "foo" }],
      ["cycles", {}],
    ];

    for (const [tool, query] of cases) {
      const args = {
        queries: ["one", "two"].map((repo) => ({ ...query, repo })),
      };

      assert.equal(
        await runCardTool(
          index,
          tool,
          args,
        ),
        await runCardTool(
          maps,
          tool,
          args,
        ),
        tool,
      );
    }
  }

  finally {
    db.close();
  }
});

it("reads a shared source once per batch and releases the cache between calls", () =>
  withFiles(
    { "a.js": "export function foo() {}", "b.js": "foo();" },
    async (root, abs) => {
      const parent = decl(
        "a.js",
        "foo",
        1,
      );

      const graph = project(
        {
          "a.js": { absPath: abs["a.js"], facts: [parent] },
          "b.js": {
            absPath: abs["b.js"],
            facts: [
              fact(
                "b.js",
                "call",
                "foo",
                1,
                { origin: { file: "a.js", symbol: parent.symbol } },
              ),
            ],
          },
        },
        root,
      );

      const original = fs.readFileSync;
      const reads: string[] = [];

      const reader = mock.method(
        fs,
        "readFileSync",
        (...args: Parameters<typeof fs.readFileSync>) => {
          reads.push(String(args[0]));

          return original(...args);
        },
      );

      syncBuiltinESMExports();

      try {
        const query = { file: "a.js", symbol: "foo" };

        const text = await runCardTool(
          graph,
          "callers",
          { queries: [query, query] },
        );

        assert.equal(bodies(text)[0], bodies(text)[1]);
        assert.equal(reads.filter((file) => file === abs["b.js"]).length, 1);
        fs.writeFileSync(abs["b.js"], "foo(2);");

        const next = await runCardTool(
          graph,
          "callers",
          { queries: [query] },
        );

        assert.match(next, /foo\(2\)/);
        assert.equal(reads.filter((file) => file === abs["b.js"]).length, 2);
      }

      finally {
        reader.mock.restore();
        syncBuiltinESMExports();
      }
    },
  ));

it("preserves the shared review scope through the dispatcher", () =>
  withFiles(
    { "a.js": "export function foo() { return 1; }\n", "b.js": "foo();\n" },
    async (root, abs) => {
      execFileSync(
        "git",
        ["init"],
        { cwd: root, stdio: "ignore" },
      );

      execFileSync(
        "git",
        ["add", "."],
        { cwd: root },
      );

      execFileSync(
        "git",
        [
          "-c",
          "user.name=test",
          "-c",
          "user.email=test@test",
          "commit",
          "-m",
          "init",
        ],
        { cwd: root, stdio: "ignore" },
      );

      const parent = decl(
        "a.js",
        "foo",
        1,
      );

      const graph = project(
        {
          "a.js": { absPath: abs["a.js"], facts: [parent], exports: ["foo"] },
          "b.js": {
            absPath: abs["b.js"],
            facts: [
              fact(
                "b.js",
                "call",
                "foo",
                1,
                { origin: { file: "a.js", symbol: parent.symbol } },
              ),
            ],
          },
        },
        root,
      );

      fs.writeFileSync(abs["a.js"], "export function foo() { return 2; }\n");

      const single = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

      const shared = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js", "b.js"] }] },
      );

      assert.match(single, /b\.js:1.*call foo/);
      assert.doesNotMatch(shared, /call foo/);
      assert.match(shared, /diff --git a\/a\.js b\/a\.js/);
      assert.doesNotMatch(shared, /^query /m);

      const independent = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }, { files: ["a.js", "b.js"] }] },
      );

      assert.deepEqual(bodies(independent), [single, shared]);
    },
  ));
