import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../code-index/lang/index.ts";
import { runCardTool as deliverCardTool } from "../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture.ts";
import { indexFromMaps } from "../../load.ts";
import { sourceRanges, sourceRows } from "../../source-assertion-fixture.ts";
import { project, withFiles } from "./fixture.ts";

function graphFromSources(root: string, sources: Record<string, string>) {
  const files = Object.fromEntries(
    Object.entries(sources).map(([file, code]) => [
      file,
      { absPath: `${root}/${file}`, facts: extractFacts(code, file).facts },
    ]),
  );

  const targets = new Map(
    Object.entries(files).flatMap(([file, { facts }]) =>
      facts
        .filter((fact) => fact.role === "decl" && !fact.importBinding)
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

it("delivers verified consumer source ranges through incoming context", () => {
  const sources = {
    "target.js": "function target() { return 1; }\n",
    "uses.js":
      "function first() { target(); }\n\nfunction second() { target(); }\n",
    "host.js": "function host() { first(); second(); }\n",
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);

    const query = {
      file: "target.js",
      symbol: "target",
      direction: "incoming",
    };

    const text = await runCardTool(
      graph,
      "context",
      { queries: [query] },
    );

    assert.deepEqual(sourceRanges(text, "uses.js"), [
      "source uses.js:1-1",
      "source uses.js:3-3",
    ]);

    assert.equal((text.match(/^\[SOURCE\] uses\.js$/gm) ?? []).length, 1);

    assert.equal((text.match(/^1 function first\(\)/gm) ?? []).length, 1);

    assert.equal((text.match(/^3 function second\(\)/gm) ?? []).length, 1);

    assert.doesNotMatch(text, /source-omitted|context limited/);
  });
});

it("delivers an outer source once when nested consumers share its lines", () => {
  const sources = {
    "target.js": "function target() { return 1; }\n",
    "uses.js": [
      "function outer() {",
      `  const payload = '${"x".repeat(200)}';`,
      "  target(payload);",
      "  function inner() { target(); }",
      "  return inner();",
      "}",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [
          { file: "target.js", symbol: "target", direction: "incoming" },
        ],
      },
    );

    assert.deepEqual(sourceRanges(text, "uses.js"), ["source uses.js:1-6"]);

    assert.deepEqual(
      text.split("\n").filter((line) => /^\d+ /.test(line)),
      sources["uses.js"]
        .split("\n")
        .map((line, index) => `${index + 1} ${line}`),
    );

    assert.doesNotMatch(text, /source-omitted|context limited/);
  });
});

it("inherits the incoming repository across usage and imported source blocks", () => {
  const sources = {
    "target.js": "export function target() { return 1; }\n",
    "uses.js": [
      'import { target } from "./target.js";',
      "",
      "function first() { target(); }",
      "",
      "function second() { target(); }",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = indexFromMaps(
      [{ ...graphFromSources(root, sources), repo: "app" }],
      { root },
    );

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [
          {
            repo: "app",
            file: "target.js",
            symbol: "target",
            direction: "incoming",
          },
        ],
      },
    );

    assert.match(text, /^context target\s+target\.js:1:.* repo app\s+/);
    assert.match(text, /incoming 2 files=1/);

    assert.equal(
      (text.match(/^ ?repo app$/gm) ?? []).length,
      2,
      text,
    );

    assert.deepEqual(sourceRanges(text, "uses.js"), [
      "source uses.js:1-1",
      "source uses.js:3-3",
      "source uses.js:5-5",
    ]);

    assert.equal((text.match(/^\[SOURCE\] uses\.js$/gm) ?? []).length, 1);

    assert.match(text, /^1 import \{ target \} from "\.\/target\.js";$/m);

    assert.match(text, /^3 function first\(\) \{ target\(\); \}$/m);
    assert.match(text, /^5 function second\(\) \{ target\(\); \}$/m);
  });
});

it("keeps complete source scopes separate for identical paths and repeated queries", () => {
  const sources = {
    "target.js": "function target() { return 1; }\n",
    "uses.js":
      "function first() { target(); }\n\nfunction second() { target(); }\n",
  };

  const files = Object.fromEntries(
    ["left", "right"].flatMap((repo) =>
      Object.entries(sources).map(([file, code]) => [`${repo}/${file}`, code]),
    ),
  );

  return withFiles(files, async (root) => {
    const graph = indexFromMaps(
      ["left", "right"].map((repo) => ({
        ...graphFromSources(`${root}/${repo}`, sources),
        repo,
      })),
      { root },
    );

    const repos = ["left", "left", "right"];

    const queries = repos.map((repo) => ({
      repo,
      file: "target.js",
      symbol: "target",
      direction: "incoming",
    }));

    const text = await runCardTool(
      graph,
      "context",
      { queries },
    );

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 3);

    for (const [index, block] of blocks.entries()) {
      assert.deepEqual(sourceRanges(block, "uses.js"), [
        "source uses.js:1-1",
        "source uses.js:3-3",
      ]);

      assert.equal(
        (block.match(new RegExp(`^ ?repo ${repos[index]}$`, "gm")) ?? [])
          .length,
        2,
        block,
      );

      assert.equal((block.match(/^\[SOURCE\] uses\.js$/gm) ?? []).length, 1);
      assert.equal(sourceRows(block).length, 2);
      assert.doesNotMatch(block, /source-omitted|context limited/);
    }
  });
});

it("groups incoming links and their complete sources under one scope per repository", () => {
  const sources = {
    "target.js": "function target() { return 1; }\n",
    "uses.js":
      "function first() { target(); }\n\nfunction second() { target(); }\n",
  };

  const files = Object.fromEntries(
    ["left", "right"].flatMap((repo) =>
      Object.entries(sources).map(([file, code]) => [`${repo}/${file}`, code]),
    ),
  );

  return withFiles(files, async (root) => {
    const graphs = ["left", "right"].map((repo) => {
      const graph = graphFromSources(`${root}/${repo}`, sources);

      for (const fact of graph.factsMap["uses.js"]!.facts) {
        if (fact.origin) fact.origin.repo = "left";
      }

      return { ...graph, repo };
    });

    const graph = indexFromMaps(graphs, { root });

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [
          {
            repo: "left",
            file: "target.js",
            symbol: "target",
            direction: "incoming",
          },
        ],
      },
    );

    assert.match(text, /incoming 4 files=2/);

    const boundary = text.indexOf("\nrepo right\n");

    assert.ok(boundary > 0, text);

    const own = text.slice(0, boundary);
    const foreign = text.slice(boundary);

    assert.deepEqual(sourceRanges(own, "uses.js"), [
      "source uses.js:1-1",
      "source uses.js:3-3",
    ]);

    assert.deepEqual(sourceRanges(foreign, "uses.js"), [
      "source uses.js:1-1",
      "source uses.js:3-3",
    ]);

    assert.equal((own.match(/^\[SOURCE\] uses\.js$/gm) ?? []).length, 1);
    assert.equal((foreign.match(/^\[SOURCE\] uses\.js$/gm) ?? []).length, 1);

    assert.equal(
      (text.match(/^ ?repo left$/gm) ?? []).length,
      2,
      text,
    );

    assert.equal(
      (text.match(/^ ?repo right$/gm) ?? []).length,
      2,
      text,
    );

    assert.equal(sourceRows(own).length, 2);
    assert.equal(sourceRows(foreign).length, 2);
  });
});

it("delivers every source range from a long consumer list through bounded tails", () => {
  const file = `${"uses".repeat(14)}.js`;
  const count = 240;

  const sources = {
    "target.js": "function target() { return 1; }\n",
    [file]: Array.from(
      { length: count },
      (_, index) => `function consumer${index}() { target(); }\n\n`,
    ).join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);

    const args = {
      queries: [{ file: "target.js", symbol: "target", direction: "incoming" }],
    };

    const partial = await deliverCardTool(
      graph,
      "context",
      args,
    );

    assert.ok(partial.length <= 16_000);
    assert.match(partial, /^delivery .*partial/m);
    assert.match(partial, /^page context/m);
    assert.doesNotMatch(partial, /source-omitted|context limited/);

    const text = await runCardTool(
      graph,
      "context",
      args,
    );

    const headers = sourceRanges(text, file);

    assert.deepEqual(
      headers,
      Array.from({ length: count }, (_, index) => {
        const line = 1 + index * 3;

        return `source ${file}:${line}-${line}`;
      }),
    );

    assert.equal(text.split(`[SOURCE] ${file}\n`).length - 1, 1);

    const rows = sourceRows(text);

    assert.deepEqual(
      rows,
      Array.from(
        { length: count },
        (_, index) =>
          `${1 + index * 3}  function consumer${index}() { target(); }`,
      ),
    );

    assert.doesNotMatch(text, /source-omitted|context limited|^page /m);
  });
});
