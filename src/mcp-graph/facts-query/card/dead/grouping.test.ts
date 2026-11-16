import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";

function groupedIndex() {
  const target = decl(
    "a.js",
    "target",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol, repo: "left" };

  const graphs = ["left", "right"].map((repo) => ({
    ...project({
      "a.js": [
        ...(repo === "left" ? [target] : []),
        decl(
          "a.js",
          "unused",
          3,
        ),
      ],
      "b.js": [
        fact(
          "b.js",
          "call",
          "target",
          2,
          { origin },
        ),
      ],
    }),
    repo,
  }));

  return indexFromMaps(graphs, { root: "/fixture" });
}

it("dead: catalog keeps identical declaration paths under distinct repository groups", async () => {
  const index = groupedIndex();

  const text = await runCardTool(
    index,
    "dead",
    { queries: [{ src: "." }] },
  );

  assert.match(text, /^dead \. 5$/m);
  assert.match(text, /kinds file=3 export=0 import=0 decl=2/);

  assert.equal(
    (text.match(/^repo left$/gm) ?? []).length,
    1,
    text,
  );

  assert.equal(
    (text.match(/^repo right$/gm) ?? []).length,
    1,
    text,
  );

  assert.equal(
    (text.match(/(?:a\.js:)?3 decl unused no-usages/g) ?? []).length,
    2,
    text,
  );

  const scoped = await runCardTool(
    index,
    "dead",
    { queries: [{ src: "a.js", repo: "right" }] },
  );

  assert.match(scoped, /^dead a\.js 2$/m);

  assert.equal(
    (scoped.match(/^repo right$/gm) ?? []).length,
    1,
    scoped,
  );

  assert.doesNotMatch(scoped, /^repo left$/m);
});
