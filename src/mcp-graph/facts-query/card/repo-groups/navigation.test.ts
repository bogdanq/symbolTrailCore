import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { repoHeaders, usageGraph, mapGraph } from "./fixture.ts";

it("shape: groups forms by repository after applying the existing form limit", async () => {
  const graph = usageGraph("one");

  graph.factsMap["b.js"]!.facts.push(
    fact(
      "b.js",
      "call",
      "foo",
      4,
      { args: ["arg"] },
    ),
  );

  const index = indexFromMaps([graph], { root: "/fixture" });

  setCardLimits(index, { SHAPE_FORM_LINES: 1 });

  const first = await runCardTool(
    index,
    "shape",
    {
      queries: [{ name: "foo" }],
    },
  );

  const all = await runCardTool(
    index,
    "shape",
    {
      queries: [{ name: "foo", more: "all" }],
    },
  );

  assert.equal(
    repoHeaders(first, "one"),
    1,
    first,
  );

  assert.equal(
    repoHeaders(all, "one"),
    1,
    all,
  );

  assert.match(first, /foo\(\)/);
  assert.match(first, /foo\(arg\)/);
  assert.match(first, /page shape/);
  assert.doesNotMatch(all, /page shape/);
});

it("callees: shares repository headings between calls and definition addresses", async () => {
  const caller = decl(
    "a.js",
    "foo",
    1,
  );

  const target = decl(
    "b.js",
    "bar",
    1,
  );

  const one = {
    ...project({
      "a.js": [
        caller,
        ...["one", "two"].map((repo, index) =>
          fact(
            "a.js",
            "call",
            "bar",
            index + 2,
            {
              parent: caller.symbol,
              origin: { file: "b.js", symbol: target.symbol, repo },
            },
          ),
        ),
      ],
      "b.js": [target],
    }),
    repo: "one",
  };

  const two = { ...project({ "b.js": [target] }), repo: "two" };
  const index = indexFromMaps([one, two], { root: "/fixture" });

  const text = await runCardTool(
    index,
    "callees",
    {
      queries: [{ file: "a.js", symbol: "foo", repo: "one" }],
    },
  );

  assert.equal(
    repoHeaders(text, "one"),
    0,
    text,
  );

  assert.equal(
    (text.match(/\brepo one\b/g) ?? []).length,
    2,
    text,
  );

  assert.equal(
    repoHeaders(text, "two"),
    1,
    text,
  );

  assert.equal(
    text.match(/bar function b\.js:1/g)?.length,
    2,
    text,
  );

  assert.doesNotMatch(text, /bar function b\.js:1 repo/);
  assert.match(text, /^    via bar a\.js:2$/m);
  assert.match(text, /^      via bar a\.js:3 repo one$/m);
  assert.match(text, /calls 2/);
});

it("empty limited pages retain group counts and continuations", async () => {
  const index = indexFromMaps([mapGraph("one")], { root: "/fixture" });

  setCardLimits(index, { MAP_DOORS: 0, SHAPE_FORM_LINES: 0 });

  const map = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area" }],
    },
  );

  const shape = await runCardTool(
    index,
    "shape",
    {
      queries: [{ name: "target" }],
    },
  );

  assert.match(map, /doors 0 of 1/);
  assert.match(map, /page map.*more: "page:/);
  assert.match(shape, /target\(\)  2/);
  assert.match(shape, /page shape/);
});
