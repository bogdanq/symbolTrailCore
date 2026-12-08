import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { mapGraph } from "./fixture.ts";

it("context keeps calls to identical symbols in different repositories separate", async () => {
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
    "context",
    {
      queries: [
        { file: "a.js", symbol: "foo", repo: "one", direction: "outgoing" },
      ],
    },
  );

  assert.match(text, /^context foo a\.js:1 repo one\n(?:decl|function)$/m);
  assert.match(text, /^outgoing 2$/m);

  assert.match(
    text,
    /^ repo one\n  a\.js\n   foo:1\n    2 call bar · → bar b\.js:1/m,
  );

  assert.match(text, /^    3 call bar · → bar b\.js:1 repo two$/m);
});

it("empty limited pages retain group counts and continuations", async () => {
  const index = indexFromMaps([mapGraph("one")], { root: "/fixture" });

  setCardLimits(index, { MAP_DOORS: 0 });

  const map = await runCardTool(
    index,
    "map",
    {
      queries: [{ prefix: "src/area" }],
    },
  );

  assert.match(map, /doors 0 of 1/);
  assert.match(map, /page map.*more: "page:/);
});
