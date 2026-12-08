import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { repoHeaders, usageGraph } from "./fixture.ts";

it("context groups calls, reads and tests under each repository once", async () => {
  const index = indexFromMaps([usageGraph("one"), usageGraph("two")], {
    root: "/fixture",
  });

  const text = await runCardTool(
    index,
    "context",
    {
      queries: [
        { file: "a.js", symbol: "foo", repo: "one", direction: "incoming" },
      ],
    },
  );

  for (const repo of ["one", "two"]) {
    assert.equal(
      repoHeaders(text, repo),
      1,
      text,
    );
  }

  assert.equal(
    (text.match(/\bone\b/g) ?? []).length,
    2,
    text,
  );

  assert.match(text, /^context foo a\.js:1 repo one$/m);
  assert.match(text, /^incoming 6 files=4$/m);

  assert.match(
    text,
    /^ repo two\n  b\.js\n   2 call foo\n   3 read foo\n\n  test 1 call\n   b\.test\.js:2 call foo$/m,
  );
});

it("context keeps the address of a foreign binding without consumers in its repository", async () => {
  const target = decl(
    "target.js",
    "target",
    1,
  );

  const binding = decl(
    "binding.js",
    "handler",
    1,
    { declKind: "variable" },
  );

  const graph = indexFromMaps(
    [
      { ...project({ "target.js": [target] }), repo: "library" },
      {
        ...project({
          "use.js": [
            fact(
              "use.js",
              "call",
              "handler",
              1,
              {
                origin: {
                  repo: "library",
                  file: "target.js",
                  symbol: target.symbol,
                },
                binding: {
                  repo: "bindings",
                  file: "binding.js",
                  symbol: binding.symbol,
                },
              },
            ),
          ],
        }),
        repo: "app",
      },
      { ...project({ "binding.js": [binding] }), repo: "bindings" },
    ],
    { root: "/fixture" },
  );

  const text = await runCardTool(
    graph,
    "context",
    {
      queries: [
        {
          repo: "library",
          file: "target.js",
          symbol: "target",
          direction: "incoming",
        },
      ],
    },
  );

  assert.match(text, /^context target target\.js:1 repo library\nfunction$/m);
  assert.match(text, /^incoming 1 files=1$/m);

  assert.match(
    text,
    /^ repo app\n  use\.js:1 call handler · binding handler binding\.js:1 repo bindings$/m,
  );

  assert.equal(
    (text.match(/\bbindings\b/g) ?? []).length,
    1,
    text,
  );

  assert.doesNotMatch(text, /^library$/m);
});

it("context continues distinct calls, reads and tests across repository pages", async () => {
  const graphs = ["one", "two"].map((repo) => {
    const graph = usageGraph(repo);
    const origin = graph.factsMap["b.js"]!.facts[0]!.origin;

    graph.factsMap["b.js"]!.facts.push(
      fact(
        "b.js",
        "call",
        "foo",
        4,
        { origin },
      ),
      fact(
        "b.js",
        "call",
        "foo",
        5,
        { origin },
      ),
    );

    return graph;
  });

  const index = indexFromMaps(graphs, { root: "/fixture" });

  setCardLimits(index, { CONTEXT_INCOMING_LIST: 5 });

  const text = await runCardTool(
    index,
    "context",
    {
      queries: [
        { file: "a.js", symbol: "foo", repo: "one", direction: "incoming" },
      ],
    },
  );

  assert.match(text, /^incoming 10 files=4$/m);

  const line = text.split("\n").find((row) => row.startsWith("page "));

  assert.ok(line);
  const next = parseMcpCall(line.slice(5));
  assert.ok(!("error" in next));
  assert.equal(next.tool, "context");

  const rest = await runCardTool(
    index,
    next.tool,
    next.args,
  );

  assert.doesNotMatch(rest, /^page context/m);

  assert.match(text, /^ repo one\n  b\.js\n   2 4 5 call foo\n   3 read foo$/m);

  assert.match(text, /^ repo two\n  b\.js:2 call foo$/m);
  assert.doesNotMatch(text, /b\.test\.js/);

  assert.match(rest, /^ repo one\n  test 1 call\n   b\.test\.js:2 call foo$/m);

  assert.match(
    rest,
    /^ repo two\n  b\.js\n   3 read foo\n   4 5 call foo\n\n  test 1 call\n   b\.test\.js:2 call foo$/m,
  );
});
