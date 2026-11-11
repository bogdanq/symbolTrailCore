import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool as deliverCardTool } from "./dispatch.ts";
import { collectDelivery as runCardTool } from "./context-delivery-fixture.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { indexFromMaps } from "./load.ts";
import { decl, fact, project, withFiles } from "./facts-query/card/fixture.ts";
import {
  mapGraph,
  usageGraph,
} from "./facts-query/card/repo-groups/fixture.ts";
import { setCardLimits } from "./facts-query/card/shared/limits.ts";
import { extractFacts } from "../code-index/lang/index.ts";

function pages(text: string) {
  return text
    .split("\n")
    .map((line) => line.trimStart())
    .filter((line) => line.startsWith("page "))
    .map((line) => {
      const call = parseMcpCall(line.slice(5));
      assert.ok(!("error" in call));

      return call;
    });
}

function consumerRepo(repo: string, count: number) {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  return {
    ...project({
      "a.js": [target],
      ...Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `b${index}.js`,
          [
            fact(
              `b${index}.js`,
              "call",
              "foo",
              1,
              { origin: { file: "a.js", symbol: target.symbol, repo: "A" } },
            ),
          ],
        ]),
      ),
    }),
    repo,
  };
}

function consumers(text: string) {
  const places: string[] = [];
  let repo = "";

  for (const line of text.split("\n")) {
    const selectedRepo = /\brepo ([AB])(?:\s|$)/.exec(line)?.[1];

    if (selectedRepo) repo = selectedRepo;

    else if (/^[AB]$/.test(line)) repo = line;

    const file = /^\s*(b\d+\.js)(?::|\s|$)/.exec(line)?.[1];

    if (file) places.push(`${repo}/${file}`);
  }

  return places;
}

it("keeps one complete selection and two independent continuations in a three-query batch", async () => {
  const graph = project(
    Object.fromEntries(
      [1, 4, 5].map((count, index) => {
        const file = `target${index}.js`;

        const target = decl(
          file,
          "foo",
          1,
        );

        return [
          file,
          [
            target,
            ...Array.from({ length: count }, (_, call) =>
              fact(
                file,
                "call",
                "foo",
                call + 2,
                { origin: { file, symbol: target.symbol } },
              ),
            ),
          ],
        ];
      }),
    ),
  );

  graph.meta.version = "one";
  setCardLimits(graph, { CALLERS_LIST: 2 });

  const first = await runCardTool(
    graph,
    "callers",
    {
      queries: [0, 1, 2].map((index) => ({
        file: `target${index}.js`,
        symbol: "foo",
      })),
    },
  );

  const blocks = first.split(/^\[\d+\]\n/m).slice(1);
  assert.match(blocks[0], /selection ·.*total 1.*remaining 0.*complete/);
  assert.equal(pages(blocks[0]).length, 0);
  assert.equal(pages(blocks[1]).length, 1);
  assert.equal(pages(blocks[2]).length, 1);

  for (const index of [1, 2]) {
    const next = pages(blocks[index])[0];

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(
      rest,
      new RegExp(
        `total ${index + 3}.*start 2.*shown ${index + 1}.*remaining 0.*complete`,
      ),
    );

    assert.equal(pages(rest).length, 0);
    assert.doesNotMatch(rest, /\[\d+\]/);
    assert.doesNotMatch(rest, new RegExp(`target${index === 1 ? 2 : 1}\\.js`));
  }
});

it("exposes a wholly hidden repository and preserves identical paths across a repository boundary", async () => {
  const graph = indexFromMaps([consumerRepo("A", 5), consumerRepo("B", 3)], {
    root: "/fixture",
    version: "one",
  });

  setCardLimits(graph, { CALLERS_LIST: 3 });
  const query = { file: "a.js", symbol: "foo", repo: "A" };

  const first = await runCardTool(
    graph,
    "callers",
    { queries: [query] },
  );

  assert.match(
    first,
    /selection ·.*total 8.*shown 3.*remaining 5.*partial.*repos covered "A" 3\/5, "B" 0\/3/,
  );

  assert.doesNotMatch(first, /^B$/m);
  const next = pages(first)[0];

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /selection ·.*start 3.*shown 5.*remaining 0.*complete/);

  assert.equal(pages(rest).length, 0);

  const all = await runCardTool(
    graph,
    "callers",
    { queries: [{ ...query, more: "all" }] },
  );

  const combined = [...consumers(first), ...consumers(rest)];
  assert.equal(new Set(combined).size, 8);
  assert.deepEqual(combined.sort(), consumers(all).sort());
});

it("bounds repository progress metadata without hiding the number of unlisted repositories", async () => {
  const graph = indexFromMaps(
    Array.from({ length: 15 }, (_, index) =>
      consumerRepo(
        index === 0 ? "A" : `repo-${String(index).padStart(2, "0")}`,
        1,
      ),
    ),
    { root: "/fixture", version: "one" },
  );

  setCardLimits(graph, { CALLERS_LIST: 1 });

  const first = await runCardTool(
    graph,
    "callers",
    { queries: [{ file: "a.js", symbol: "foo", repo: "A" }] },
  );

  const progress = first
    .split("\n")
    .find((line) => line.startsWith("selection ·"))!;

  assert.match(progress, /total 15.*remaining 14/);
  assert.match(progress, /\+7 repos \(7 remaining\)/);
  assert.ok(progress.length < 650);
});

it("uses the same all-role and repository-aware counts as the callers selection", async () => {
  const graph = indexFromMaps([usageGraph("one"), usageGraph("two")], {
    root: "/fixture",
    version: "one",
  });

  const text = await runCardTool(
    graph,
    "callers",
    { queries: [{ file: "a.js", symbol: "foo", repo: "one" }] },
  );

  assert.match(text, /^callers 6 · 4 files$/m);
  assert.match(text, /selection ·.*total 6.*shown 6.*remaining 0/);
  assert.match(text, /testCall 2/);
});

it("find and dead preserve full multi-repository selections across hidden-repository boundaries", async () => {
  const repos = ["A", "B"].map((repo) => ({
    ...project(
      Object.fromEntries(
        Array.from({ length: 3 }, (_, index) => [
          `b${index}.js`,
          [
            decl(
              `b${index}.js`,
              "foo",
              1,
            ),
          ],
        ]),
      ),
    ),
    repo,
  }));

  for (const method of ["find", "dead"] as const) {
    const graph = indexFromMaps(repos, { root: "/fixture", version: "one" });
    setCardLimits(graph, { FIND_NAME: 2, DEAD_LIST: 2 });
    const query = method === "find" ? { name: "foo" } : { src: "." };

    const first = await runCardTool(
      graph,
      method,
      { queries: [query] },
    );

    assert.match(
      first,
      /total 6.*shown 2.*remaining 4.*repos covered "A" 2\/3, "B" 0\/3/,
    );

    const next = pages(first)[0];

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    const all = await runCardTool(
      graph,
      method,
      { queries: [{ ...query, more: "all" }] },
    );

    const combined = [...consumers(first), ...consumers(rest)];

    assert.equal(
      new Set(combined).size,
      6,
      method,
    );

    assert.deepEqual(
      combined.sort(),
      consumers(all).sort(),
      method,
    );

    assert.equal(pages(rest).length, 0);
  }
});

it("one shape continuation crosses repository boundaries without repeating the delivered prefix", async () => {
  const graph = indexFromMaps([consumerRepo("A", 3), consumerRepo("B", 3)], {
    root: "/fixture",
    version: "one",
  });

  setCardLimits(graph, { SHAPE_FORM_LINES: 2 });

  const first = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  assert.match(
    first,
    /total 6.*shown 2.*remaining 4.*repos covered "A" 2\/3, "B" 0\/3/,
  );

  const next = pages(first)[0];

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  const all = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo", more: "all" }] },
  );

  const combined = [...consumers(first), ...consumers(rest)];
  assert.equal(new Set(combined).size, 6);
  assert.deepEqual(combined.sort(), consumers(all).sort());
  assert.equal(pages(rest).length, 0);
});

it("interleaves independent map scopes and all starts every section from zero", async () => {
  const graph = indexFromMaps(
    ["one", "two", "three", "four", "five"].map(mapGraph),
    { root: "/fixture", version: "one" },
  );

  setCardLimits(graph, { MAP_DOORS: 2, MAP_NEIGHBORS: 2 });

  const first = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  assert.match(first, /selection · partial \(2\/4 scopes complete\)/);
  const [doors, neighbors] = pages(first);

  const d1 = await runCardTool(
    graph,
    doors.tool,
    doors.args,
  );

  assert.match(
    d1,
    /selection "doors".*start 2.*shown 3.*remaining 0.*complete/,
  );

  assert.doesNotMatch(d1, /selection ·|neighbors|inside|hotspot|open callers/);

  const n1 = await runCardTool(
    graph,
    neighbors.tool,
    neighbors.args,
  );

  assert.match(
    n1,
    /selection "neighbors".*start 2.*shown 3.*remaining 0.*complete/,
  );

  assert.doesNotMatch(n1, /selection ·|doors|inside|hotspot/);
  assert.equal(pages(d1).length, 0);
  assert.equal(pages(n1).length, 0);

  assert.equal(
    await runCardTool(
      graph,
      neighbors.tool,
      neighbors.args,
    ),
    n1,
  );

  const all = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "all" }] },
  );

  assert.match(all, /selection · complete \(4\/4 scopes complete\)/);
  assert.equal(pages(all).length, 0);

  for (const scope of ["doors", "neighbors", "inside", "hotspot"])
    assert.match(
      all,
      new RegExp(
        `selection "${scope}".*total 5.*start 0.*shown 5.*remaining 0.*complete`,
      ),
    );
});

it("distinguishes a complete shape form from an incomplete initial card", async () => {
  const graph = project({
    "b.js": [
      fact(
        "b.js",
        "call",
        "foo",
        1,
      ),
      ...[2, 3, 4, 5].map((line) =>
        fact(
          "b.js",
          "call",
          "foo",
          line,
          { args: ["arg"] },
        ),
      ),
    ],
  });

  graph.meta.version = "one";
  setCardLimits(graph, { SHAPE_FORM_LINES: 2 });

  const first = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  assert.match(first, /selection · partial \(1\/2 scopes complete\)/);
  assert.match(first, /selection "foo\(\)".*remaining 0.*complete/);
  assert.equal(pages(first).length, 1);
  const next = pages(first)[0];

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(
    rest,
    /selection "foo\(arg\)".*start 2.*shown 2.*remaining 0.*complete/,
  );

  assert.doesNotMatch(rest, /selection ·|foo\(\) /);
  assert.equal(pages(rest).length, 0);
});

it("rejects unsupported continuation actions and keeps valid legacy map offsets", async () => {
  const graph = indexFromMaps([mapGraph("one"), mapGraph("two")], {
    root: "/fixture",
    version: "one",
  });

  for (const more of ["all", "page:broken", "anything"])
    assert.match(
      await runCardTool(
        graph,
        "cycles",
        { queries: [{ more }] },
      ),
      /^invalid-input:/,
    );

  for (const more of ["anything", "doors -1", "doors 999999999999999999999"])
    assert.match(
      await runCardTool(
        graph,
        "map",
        { queries: [{ prefix: "src/area", more }] },
      ),
      /^invalid-input:/,
    );

  assert.match(
    await runCardTool(
      graph,
      "callers",
      {
        queries: [
          { file: "src/area/a.js", repo: "one", more: "ignored-file.js" },
        ],
      },
    ),
    /^invalid-input:/,
  );

  const legacy = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "doors 1" }] },
  );

  assert.match(legacy, /selection "doors".*start 1.*shown 1.*remaining 0/);
});

it("delivers exact addresses for oversized same-line sites and removes the final tail", async () => {
  const sources = {
    "a.js": "export function foo() {}\n",
    "b.js": `foo('${"x".repeat(70_000)}'); foo('${"y".repeat(70_000)}');\n`,
  };

  await withFiles(sources, async (root, abs) => {
    const target = extractFacts(sources["a.js"], "a.js").facts.find(
      (row) => row.role === "decl",
    )!;

    const calls = extractFacts(sources["b.js"], "b.js").facts;

    for (const row of calls)
      if (row.role === "call")
        row.origin = { file: "a.js", symbol: target.symbol };

    const graph = project(
      {
        "a.js": { absPath: abs["a.js"], facts: [target] },
        "b.js": { absPath: abs["b.js"], facts: calls },
      },
      root,
    );

    graph.meta.version = "one";
    setCardLimits(graph, { CALLERS_LIST: 1 });

    const first = await runCardTool(
      graph,
      "callers",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    assert.match(first, /^b.js:1:1 call foo/m);
    assert.doesNotMatch(first, /truncated|context limited/);
    assert.ok(first.includes("x".repeat(70_000)));
    assert.match(first, /shown 1.*remaining 1.*partial/);

    assert.ok(
      (
        await deliverCardTool(
          graph,
          "callers",
          {
            queries: [{ file: "a.js", symbol: "foo" }],
          },
        )
      ).length <= 16_000,
    );

    const next = pages(first)[0];

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.doesNotMatch(rest, /truncated|context limited/);
    assert.ok(rest.includes("y".repeat(70_000)));
    assert.match(rest, /start 1.*shown 1.*remaining 0.*complete/);

    const locations = [first, rest].flatMap((text) =>
      [...text.matchAll(/^b.js:1:(\d+) call foo/gm)].map((match) => match[1]),
    );

    assert.equal(new Set(locations).size, 2);
    assert.equal(pages(rest).length, 0);

    const shape = await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo" }] },
    );

    assert.match(shape, /selection · complete \(1\/1 scopes complete\)/);
    assert.match(shape, /selection "foo\(\)".*shown 2.*remaining 0.*complete/);
    assert.doesNotMatch(shape, /truncated|context limited/);
    assert.ok(shape.includes("x".repeat(70_000)));
    assert.ok(shape.includes("y".repeat(70_000)));

    const shapeColumns = [...shape.matchAll(/\b1:(\d+)/g)].map((match) =>
      Number(match[1]),
    );

    assert.deepEqual(shapeColumns, [1, 70010]);
    assert.equal(pages(shape).length, 0);
  });
});

it("oversized optional callee names do not make their addresses inaccessible", async () => {
  const host = decl(
    "host.js",
    "host",
    1,
  );

  const graph = project({
    "host.js": [
      host,
      fact(
        "host.js",
        "call",
        "x".repeat(70_000),
        2,
        { parent: host.symbol },
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "callees",
    { queries: [{ file: "host.js", symbol: "host" }] },
  );

  assert.doesNotMatch(text, /^addresses-only:/);
  assert.ok(text.includes(`host.js:2 call ${"x".repeat(70_000)}`));
  assert.match(text, /remaining 0.*complete/);
  assert.equal(pages(text).length, 0);
});
