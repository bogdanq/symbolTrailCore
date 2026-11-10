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

it("dead: keeps the selected repository in the header and groups foreign usages once", async () => {
  const text = await runCardTool(
    groupedIndex(),
    "dead",
    { queries: [{ file: "a.js", symbol: "target", repo: "left" }] },
  );

  assert.match(text, /^target\s+a\.js:1 repo left\s+live$/m);
  assert.match(text, /prod 2 · test 0/);

  assert.equal(
    (text.match(/\brepo left\b/g) ?? []).length,
    1,
    text,
  );

  assert.doesNotMatch(text, /^left$/m);

  assert.equal(
    (text.match(/^right$/gm) ?? []).length,
    1,
    text,
  );

  const boundary = text.indexOf("\nright\n");

  assert.ok(boundary > 0, text);
  assert.match(text.slice(0, boundary), /^b\.js:2 call target$/m);
  assert.match(text.slice(boundary), /^  b\.js:2 call target$/m);
});

it("dead: retains an unused declaration repository even without a usage group", async () => {
  const text = await runCardTool(
    groupedIndex(),
    "dead",
    { queries: [{ file: "a.js", symbol: "unused", repo: "right" }] },
  );

  assert.match(text, /^unused\s+a\.js:3 repo right\s+dead$/m);
  assert.match(text, /prod 0 · test 0/);
  assert.match(text, /total 0.*complete/);
});

it("dead: catalog keeps identical declaration paths under distinct repository groups", async () => {
  const index = groupedIndex();

  const text = await runCardTool(
    index,
    "dead",
    { queries: [{}] },
  );

  assert.match(text, /^dead  2$/m);

  assert.equal(
    (text.match(/^left$/gm) ?? []).length,
    1,
    text,
  );

  assert.equal(
    (text.match(/^right$/gm) ?? []).length,
    1,
    text,
  );

  assert.equal(
    (text.match(/a\.js:3 decl unused/g) ?? []).length,
    2,
    text,
  );

  const scoped = await runCardTool(
    index,
    "dead",
    { queries: [{ file: "a.js", repo: "right" }] },
  );

  assert.match(scoped, /^dead a\.js  1$/m);

  assert.equal(
    (scoped.match(/^right$/gm) ?? []).length,
    1,
    scoped,
  );

  assert.doesNotMatch(scoped, /^left$/m);
});
