import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { setCardLimits } from "../shared/limits.ts";
import { repoHeaders, mapGraph } from "./fixture.ts";

it("map: retains identical paths from different repositories and scoped transitions", async () => {
  const graphs = ["one", "two"].map(mapGraph);

  const index = indexFromMaps(graphs, { root: "/fixture" });

  const text = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area" }],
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
    text.match(/target\s+src\/area\/a.js:1\s+fanIn=1/g)?.length,
    4,
    text,
  );

  assert.equal(
    text.match(/← other\.js\s+1/g)?.length,
    2,
    text,
  );

  assert.equal(
    text.match(/src\/area\/a.js\s+1 sha/g)?.length,
    2,
    text,
  );

  assert.doesNotMatch(text, /fanIn=2/);
  assert.match(text, /open context\(.*repo: "one".*direction: "incoming"/);

  const scoped = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area", repo: "two" }],
    },
  );

  assert.match(scoped, /repo two/);
  assert.doesNotMatch(scoped, /\bone\b/);

  setCardLimits(index, { MAP_DOORS: 1 });

  const first = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area" }],
    },
  );

  const second = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area", more: "doors 1" }],
    },
  );

  assert.match(first, /page map.*more: "page:/);
  assert.doesNotMatch(second, /page map.*more: "doors/);

  assert.equal(
    first.match(/doors 1 of 1/g)?.length,
    1,
    first,
  );

  assert.match(second, /\nrepo two\n doors 1 of 1/);
});
