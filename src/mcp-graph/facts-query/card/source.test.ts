import assert from "node:assert/strict";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { it } from "node:test";
import { extractFacts } from "../../../code-index/lang/index.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../sqlite/store.ts";
import { runCardTool as deliverCardTool } from "../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import {
  sourceRanges,
  sourceRows as sourceLines,
} from "../../source-assertion-fixture.ts";
import type { GraphData } from "../../types.ts";
import { project, withFiles } from "./fixture.ts";

function sourceGraph(root: string, sources: Record<string, string>): GraphData {
  const files = Object.fromEntries(
    Object.entries(sources).map(([file, code]) => [
      file,
      { absPath: `${root}/${file}`, facts: extractFacts(code, file).facts },
    ]),
  );

  const targets = new Map(
    Object.entries(files).flatMap(([file, { facts }]) =>
      facts
        .filter((fact) => fact.role === "decl" && fact.declKind === "function")
        .map((fact) => [fact.name, { file, symbol: fact.symbol }] as const),
    ),
  );

  for (const { facts } of Object.values(files)) {
    for (const fact of facts) {
      if (fact.role === "call") fact.origin = targets.get(fact.name);
    }
  }

  return project(files, root);
}

for (const extension of ["js", "ts"]) {
  it(`shows caller and callee source by direction in ${extension}`, () => {
    const type = extension === "ts" ? ": number" : "";
    const a = `a.${extension}`;
    const b = `b.${extension}`;

    const bodies = {
      [a]: `export function foo(value${type} = 7) {\n  return value + 1;\n}\n`,
      [b]: `import { foo } from "./${a}";\nexport function bar(value${type} = 9) {\n  if (value < 0) return 0;\n  return foo(value);\n}\n`,
    };

    const sources = Object.fromEntries(
      Object.entries(bodies).map(([file, body]) => [
        file,
        extension === "js" ? body.replace(/\n/g, "\r\n") : body,
      ]),
    );

    return withFiles(sources, async (root) => {
      const graph = sourceGraph(root, sources);

      const incoming = await runCardTool(
        graph,
        "context",
        {
          queries: [{ file: a, symbol: "foo", direction: "incoming" }],
        },
      );

      assert.match(incoming, /^incoming \d+ files=\d+$/m);
      assert.match(incoming, /b\.[jt]s(?:[:\d]+)?[^\n]*\bcall\b/);
      assert.deepEqual(sourceRanges(incoming, a), []);
      assert.deepEqual(sourceRanges(incoming, b), [`source ${b}:1-5`]);
      assert.match(incoming, /return foo\(value\);/);

      const outgoing = await runCardTool(
        graph,
        "context",
        {
          queries: [{ file: b, symbol: "bar", direction: "outgoing" }],
        },
      );

      assert.ok(outgoing.includes(`function bar(value${type} = 9)`), outgoing);

      assert.ok(
        outgoing.includes(`call foo · args value · → foo ${a}:1`),
        outgoing,
      );

      assert.deepEqual(sourceRanges(outgoing, b), [`source ${b}:1-5`]);
      assert.deepEqual(sourceRanges(outgoing, a), []);
      assert.equal((outgoing.match(/return foo\(value\);/g) ?? []).length, 1);
    });
  });
}

it("delivers the complete verified selected body", () => {
  const sources = {
    "a.js": [
      "function large() {",
      ...Array.from({ length: 60 }, (_, index) => `  process(${index});`),
      "}",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file: "a.js", symbol: "large", more: "all" }],
      },
    );

    assert.match(text, /^outgoing 60$/m);
    assert.deepEqual(sourceRanges(text, "a.js"), ["source a.js:1-62"]);
    assert.match(text, /^61 .*process\(59\);$/m);
  });
});

it("delivers an oversized short body and refuses missing or shifted source", () => {
  const sources = {
    "a.js": "function foo() { return 1; }\n",
    "b.js": `function bar() {\n  const payload = "${"x".repeat(2500)}";\n  return foo(payload);\n}\n`,
  };

  return withFiles(sources, async (root, abs) => {
    const graph = sourceGraph(root, sources);
    const query = { file: "b.js", symbol: "bar" };

    const text = await runCardTool(
      graph,
      "context",
      { queries: [query] },
    );

    assert.match(text, /^context bar b\.js:1/m);
    assert.deepEqual(sourceRanges(text, "b.js"), ["source b.js:1-4"]);
    assert.deepEqual(sourceRanges(text, "a.js"), []);
    assert.equal((text.match(/x{2500}/g) ?? []).length, 1);

    fs.writeFileSync(abs["b.js"], "function bar() { return foo(); }\n");

    const shifted = await runCardTool(
      graph,
      "context",
      { queries: [query] },
    );

    assert.deepEqual(sourceRanges(shifted, "b.js"), []);
    fs.rmSync(abs["b.js"]);

    const missing = await runCardTool(
      graph,
      "context",
      { queries: [query] },
    );

    assert.deepEqual(sourceRanges(missing, "b.js"), []);
    assert.match(missing, /call foo/);
  });
});

it("deduplicates nested bodies within each independent query of a batch", () => {
  const sources = {
    "a.js": [
      "function outer() {",
      "  function inner() {",
      "    return 42;",
      "  }",
      "  return inner() + inner();",
      "}",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [
          { file: "a.js", symbol: "inner" },
          { file: "a.js", symbol: "outer" },
          { file: "a.js", symbol: "outer" },
        ],
      },
    );

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 3);

    for (const block of blocks) {
      const rows = sourceLines(block);
      const expected = [1, 2, 3, 4, 5, 6];

      assert.deepEqual(
        rows.map((line) => parseInt(line)),
        expected,
      );

      assert.equal((block.match(/return 42;/g) ?? []).length, 1);
    }

    assert.match(text, /^\[3\]$/m);
  });
});

it("bounds batch delivery while preserving the full source of every independent query", () => {
  const sources = Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [
      `f${index}.js`,
      `function f${index}() {\n  return "${String(index).repeat(12_000)}";\n}\n`,
    ]),
  );

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const queries = Array.from({ length: 8 }, (_, index) => ({
      file: `f${index}.js`,
      symbol: `f${index}`,
    }));

    const partial = await deliverCardTool(
      graph,
      "context",
      { queries },
    );

    assert.ok(partial.length <= 8 * 11_000);
    assert.equal((partial.match(/^delivery .*partial/gm) ?? []).length, 8);
    assert.equal((partial.match(/^page context/gm) ?? []).length, 8);
    assert.doesNotMatch(partial, /source-omitted|context limited/);

    const batch = await runCardTool(
      graph,
      "context",
      { queries },
    );

    const blocks = batch.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 8);

    for (const [index, block] of blocks.entries()) {
      assert.deepEqual(sourceRanges(block, `f${index}.js`), [
        `source f${index}.js:1-3`,
      ]);

      assert.deepEqual(
        sourceLines(block),
        sources[`f${index}.js`]
          .trimEnd()
          .split("\n")
          .map((line, number) => `${number + 1}  ${line}`),
      );
    }

    const next = await runCardTool(
      graph,
      "context",
      { queries: [queries[7]] },
    );

    assert.deepEqual(sourceRanges(next, "f7.js"), ["source f7.js:1-3"]);
    assert.doesNotMatch(next, /source-omitted|context limited|^page /m);

    const repeated = await runCardTool(
      graph,
      "context",
      { queries: [...queries.slice(0, 7), queries[6]] },
    );

    assert.equal((repeated.match(/^\[SOURCE\] f6\.js$/gm) ?? []).length, 2);
  });
});

it("returns declaration and parent ranges without bodies in list cards", () => {
  const sources = {
    "a.js": "function foo() {\n  return 1;\n}\n",
    "b.js": "function bar() {\n  return foo();\n}\n",
    "c.js": "function unused() {\n  return 2;\n}\n",
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const find = await runCardTool(
      graph,
      "find",
      { queries: [{ name: "foo" }] },
    );

    const dead = await runCardTool(
      graph,
      "dead",
      { queries: [{ src: "c.js" }] },
    );

    const file = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "c.js" }] },
    );

    assert.match(find, /a\.js:1:10-3 decl foo/);
    assert.match(dead, /c\.js\n[\s\S]*1:10-3 decl unused no-usages/);
    assert.match(file, /1:10-3 unused/);

    for (const text of [find, dead, file])
      assert.doesNotMatch(text, /^source /m);
  });
});

it("includes arrow functions, methods and classes at their declaration boundaries", () => {
  const sources = {
    "a.js": "function foo(value) { return value; }\n",
    "b.js":
      "class Box {\n  consume(value = '🙂') {\n    return foo(value);\n  }\n}\n",
    "c.js": "const arrow = (value = '🙂') => {\n  return foo(value);\n};\n",
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const method = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file: "b.js", symbol: "consume" }],
      },
    );

    const arrow = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file: "c.js", symbol: "arrow" }],
      },
    );

    const selectedClass = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file: "b.js", symbol: "Box" }],
      },
    );

    assert.deepEqual(sourceRanges(method, "b.js"), ["source b.js:2-4"]);
    assert.deepEqual(sourceRanges(arrow, "c.js"), ["source c.js:1-3"]);
    assert.match(arrow, /1 const arrow = \(value = '🙂'\) => \{/);
    assert.deepEqual(sourceRanges(selectedClass, "b.js"), ["source b.js:1-5"]);
    assert.equal(sourceLines(selectedClass).length, 5);
  });
});

it("keeps bodies from identical file ids separate across repositories", () =>
  withFiles({ "one.js": "", "two.js": "" }, async (root) => {
    const graphs = ["one", "two"].map((repo) => {
      const folder = `${root}/${repo}`;
      const sources = { "a.js": `function foo() {\n  return "${repo}";\n}\n` };

      fs.mkdirSync(folder);
      fs.writeFileSync(`${folder}/a.js`, sources["a.js"]);

      return { ...sourceGraph(folder, sources), repo };
    });

    const index = indexFromMaps(graphs, { root });

    const text = await runCardTool(
      index,
      "context",
      {
        queries: graphs.map(({ repo }) => ({
          file: "a.js",
          symbol: "foo",
          repo,
        })),
      },
    );

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 2);

    for (const [index, repo] of ["one", "two"].entries()) {
      const block = blocks[index]!;
      const other = repo === "one" ? "two" : "one";

      assert.match(
        block,
        new RegExp(`^context foo a\\.js:1:\\d+-3 repo ${repo}$`, "m"),
      );

      assert.deepEqual(sourceRanges(block, "a.js"), ["source a.js:1-3"]);
      assert.ok(block.includes(`2   return "${repo}";`), block);
      assert.ok(!block.includes(`return "${other}"`), block);
      assert.equal(sourceLines(block).length, 3);
    }

    assert.equal(sourceLines(text).length, 6);
  }));

it("returns the same source blocks and ranges from SQLite and maps", () => {
  const sources = {
    "a.ts": "export function foo(value = 7) {\n  return value + 1;\n}\n",
    "b.ts": "export function bar() {\n  return foo();\n}\n",
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);
    const db = openIndex(`${root}/index.sqlite`);

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "fixture" },
      );

      const sql = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        { root },
      );

      sql.sql = { db, repo: "app" };
      const index = indexFromMaps([sql], { root });

      index.db = db;

      for (const [tool, query] of [
        ["context", { file: "a.ts", symbol: "foo" }],
        ["context", { file: "b.ts", symbol: "bar" }],
        ["find", { name: "foo" }],
      ] as const) {
        const args = { queries: [query] };

        const actual = await runCardTool(
          index,
          tool,
          args,
        );

        const expected = await runCardTool(
          graph,
          tool,
          args,
        );

        assert.equal(
          actual,
          expected,
          tool,
        );
      }
    }

    finally {
      db.close();
    }
  });
});

it("adds external consumer source to review without repeating reviewed files", () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "b.js": "export function bar() {\n  return foo();\n}\n",
  };

  return withFiles(sources, async (root, abs) => {
    const graph = sourceGraph(root, sources);

    execFileSync(
      "git",
      ["init"],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["add", "."],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture"],
      { cwd: root, stdio: "ignore" },
    );

    fs.writeFileSync(
      abs["a.js"],
      sources["a.js"].replace("return 1", "return 2"),
    );

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.match(text, /^diff --git a\/a\.js b\/a\.js$/m);
    assert.deepEqual(sourceRanges(text, "b.js"), ["source b.js:1-3"]);
    assert.match(text, /bar:1:17-3/);
    assert.doesNotMatch(text, /^\[SOURCE\] a\.js/m);
    assert.equal((text.match(/return foo\(\);/g) ?? []).length, 1);
  });
});
