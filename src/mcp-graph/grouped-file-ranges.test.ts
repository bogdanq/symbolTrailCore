import { sourceRanges } from "./source-assertion-fixture.ts";
import { contextCard } from "./facts-query/card/context/index.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../code-index/lang/index.ts";
import { collectDelivery } from "./context-delivery-fixture.ts";
import { runCardTool } from "./dispatch.ts";
import { indexFromMaps } from "./load.ts";
import { project, withFiles } from "./facts-query/card/fixture.ts";

function sourceGraph(root: string, sources: Record<string, string>) {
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

function groupedSource(text: string, file: string): string[] {
  const lines = text.split("\n");
  const heading = `[SOURCE] ${file}`;
  const start = lines.indexOf(heading);

  assert.notEqual(
    start,
    -1,
    text,
  );

  assert.equal(
    lines.filter((line) => line === heading).length,
    1,
    text,
  );

  const body: string[] = [];

  for (const line of lines.slice(start + 1)) {
    if (!/^\d+ /.test(line)) break;

    body.push(line);
  }

  return body;
}

it("groups the source ranges of consumers in the retained find renderer", () => {
  const sources = {
    "target.js": "export function target() { return 1; }\n",
    "uses.js": [
      'import { target } from "./target.js";',
      "",
      "function first() {",
      "  target();",
      "",
      "}",
      "",
      "function second() {",
      "  target();",
      "}",
    ].join("\n"),
  };

  return withFiles(sources, (root) => {
    const graph = sourceGraph(root, sources);

    const text = contextCard(graph, {
      direction: "incoming",
      file: "target.js",
      symbol: "target",
    });

    const source = groupedSource(text, "uses.js");

    assert.deepEqual(sourceRanges(text, "uses.js"), [
      "source uses.js:1-1",
      "source uses.js:3-6",
      "source uses.js:8-10",
    ]);

    assert.deepEqual(
      source,
      sources["uses.js"]
        .split("\n")
        .flatMap((line, index) =>
          index === 1 || index === 6 ? [] : [`${index + 1} ${line}`],
        ),
    );

    assert.doesNotMatch(text, /^\[SOURCE\] uses\.js:/m);
    assert.doesNotMatch(source.join("\n"), /^ :/m);
  });
});

it("keeps grouped sources independent across repositories and repeated queries", () => {
  const sources = (repo: string) => ({
    "target.js": "function target() { return 1; }\n",
    "uses.js": [
      "function first() {",
      `  target("${repo}");`,
      "}",
      "",
      "function second() {",
      `  target("${repo}");`,
      "}",
    ].join("\n"),
  });

  const files = Object.fromEntries(
    ["left", "right"].flatMap((repo) =>
      Object.entries(sources(repo)).map(([file, code]) => [
        `${repo}/${file}`,
        code,
      ]),
    ),
  );

  return withFiles(files, async (root) => {
    const graphs = ["left", "right"].map((repo) => {
      const graph = sourceGraph(`${root}/${repo}`, sources(repo));

      for (const fact of graph.factsMap["uses.js"]!.facts) {
        if (fact.origin) fact.origin.repo = "left";
      }

      return { ...graph, repo };
    });

    const graph = indexFromMaps(graphs, { root });

    const queries = ["left", "right", "left", "right"].map((repo) => ({
      repo,
      file: "uses.js",
      symbol: "first",
      direction: "outgoing",
    }));

    const text = await collectDelivery(
      graph,
      "context",
      { queries },
    );

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(
      blocks.length,
      queries.length,
      text,
    );

    for (const [index, { repo }] of queries.entries()) {
      const block = blocks[index];
      const source = groupedSource(block, "uses.js");

      assert.deepEqual(sourceRanges(block, "uses.js"), ["source uses.js:1-3"]);

      assert.deepEqual(source, [
        "1 function first() {",
        `2   target("${repo}");`,
        "3 }",
      ]);
    }
  });
});

it("uses the same selected source range as the file inventory", () => {
  const sources = {
    "declarations.js": [
      "function first() {",
      "  return 1;",
      "}",
      "",
      "function second() {",
      "  return 2;",
      "}",
    ].join("\n"),
  };

  return withFiles(sources, async (root) => {
    const graph = sourceGraph(root, sources);

    const full = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "declarations.js", symbol: "first" }] },
    );

    const grouped = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "declarations.js" }] },
    );

    assert.match(full, /^context first declarations\.js:1:\d+(?:-\d+)?$/m);

    assert.deepEqual(sourceRanges(full, "declarations.js"), [
      "source declarations.js:1-3",
    ]);

    assert.match(grouped, /^ 1:10-3 first /m);
    assert.match(grouped, /^ 5:10-7 second /m);
    assert.doesNotMatch(grouped, /^ :\d/m);
    assert.doesNotMatch(grouped, /^source /m);
  });
});
