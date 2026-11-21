import { sourceRanges } from "./source-assertion-fixture.ts";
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

function groupedSource(text: string, file: string, _pad = ""): string[] {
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

for (const tool of ["callers", "callees"] as const) {
  it(`groups ${tool} source ranges by file without losing physical lines`, () => {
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
      "host.js": "function host() { first(); second(); }\n",
    };

    return withFiles(sources, async (root) => {
      const graph = sourceGraph(root, sources);

      const query =
        tool === "callers"
          ? { file: "target.js", symbol: "target" }
          : { file: "host.js", symbol: "host" };

      const text = await runCardTool(
        graph,
        tool,
        { queries: [query] },
      );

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
}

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
    const query = { repo: "left", file: "target.js", symbol: "target" };

    const text = await collectDelivery(
      graph,
      "callers",
      { queries: [query, query] },
    );

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(
      blocks.length,
      2,
      text,
    );

    for (const block of blocks) {
      const ownSection = block
        .split("\nrepo left\n")[1]!
        .split("\nrepo right\n")[0]!;

      const foreignSection = block.split("\nrepo right\n")[1]!;

      const own = groupedSource(
        ownSection,
        "uses.js",
        "  ",
      );

      const foreign = groupedSource(
        foreignSection,
        "uses.js",
        "  ",
      );

      assert.deepEqual(sourceRanges(ownSection, "uses.js"), [
        "source uses.js:1-3",
        "source uses.js:5-7",
      ]);

      assert.deepEqual(sourceRanges(foreignSection, "uses.js"), [
        "source uses.js:1-3",
        "source uses.js:5-7",
      ]);

      assert.equal((own.join("\n").match(/target\("left"\)/g) ?? []).length, 2);

      assert.equal(
        (foreign.join("\n").match(/target\("right"\)/g) ?? []).length,
        2,
      );

      assert.doesNotMatch(own.join("\n"), /target\("right"\)/);
      assert.doesNotMatch(foreign.join("\n"), /target\("left"\)/);

      assert.equal(
        (block.match(/^repo right$/gm) ?? []).length,
        1,
        block,
      );

      assert.doesNotMatch(block, /^\s*\[SOURCE\] uses\.js:/m);
    }
  });
});

it("uses identical declaration ranges in full and file-relative addresses", () => {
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
      "callers",
      { queries: [{ file: "declarations.js", symbol: "first" }] },
    );

    const grouped = await runCardTool(
      graph,
      "callers",
      { queries: [{ file: "declarations.js" }] },
    );

    assert.match(full, /^first\s+declarations\.js:1:10-3\s/);
    assert.match(grouped, /^ 1:10-3 first /m);
    assert.match(grouped, /^ 5:10-7 second /m);
    assert.doesNotMatch(grouped, /^ :\d/m);
    assert.doesNotMatch(grouped, /^source /m);
  });
});
