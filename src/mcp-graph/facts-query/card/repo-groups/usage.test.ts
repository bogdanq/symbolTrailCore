import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { repoHeaders, usageGraph } from "./fixture.ts";

for (const tool of ["callers", "dead", "find"] as const) {
  it(`${tool}: groups calls, reads and tests under each repository once`, async () => {
    const index = indexFromMaps([usageGraph("one"), usageGraph("two")], {
      root: "/fixture",
    });

    const query =
      tool === "find"
        ? { file: "a.js", name: "foo", repo: "one" }
        : { file: "a.js", symbol: "foo", repo: "one" };

    const text = await runCardTool(
      index,
      tool,
      { queries: [query] },
    );

    for (const repo of ["one", "two"]) {
      assert.equal(
        repoHeaders(text, repo),
        repo === "one" ? 0 : 1,
        text,
      );
    }

    assert.equal(
      (text.match(/\bone\b/g) ?? []).length,
      1,
      text,
    );

    assert.match(text, /^foo\s+a\.js:1 repo one\s+/);

    const two = text.slice(text.indexOf("\ntwo\n"));

    assert.match(two, /b\.js:2 call foo/);
    assert.match(two, /read 1/);
    assert.match(two, /b\.js:3 read/);
    assert.match(two, /b\.test\.js:2/);
    assert.match(two, /test  1 call/);
  });
}

it("callers: groups a foreign binding even when its repository has no consumers", async () => {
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
    "callers",
    { queries: [{ repo: "library", file: "target.js", symbol: "target" }] },
  );

  assert.match(text, /^target\s+target\.js:1 repo library\s+/);
  assert.match(text, /callers 1 · 1 files/);
  assert.match(text, /^app\n\s+use\.js:1 call handler/m);
  assert.match(text, /^bindings\n  binding handler binding\.js:1$/m);

  assert.equal(
    (text.match(/\bbindings\b/g) ?? []).length,
    1,
    text,
  );

  assert.doesNotMatch(text, /^library$/m);
});

it("callers: preserves repository counts and categories without prioritizing calls on a capped page", async () => {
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

  setCardLimits(index, { CALLERS_LIST: 5 });

  const text = await runCardTool(
    index,
    "callers",
    {
      queries: [{ file: "a.js", symbol: "foo", repo: "one" }],
    },
  );

  assert.equal(
    text.match(/b\.js  3 call/g)?.length,
    1,
    text,
  );

  assert.match(text, /fanIn 8/);
  assert.match(text, /page callers/);
  assert.match(text, /repos covered "one" 5\/5, "two" 0\/5/);

  assert.match(
    text,
    /categories covered · prod call 3\/6 · prod read 1\/2 · test call 1\/2/,
  );

  const line = text.split("\n").find((row) => row.startsWith("page "));

  assert.ok(line);
  const next = parseMcpCall(line.slice(5));
  assert.ok(!("error" in next));

  const rest = await runCardTool(
    index,
    next.tool,
    next.args,
  );

  assert.match(rest, /two\n\s+b.js  3 call/);
  assert.match(rest, /remaining 0.*complete/);
});
