import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";

it("groups callers similarity hints with their repository without repeating its name", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const first = decl(
    "first.js",
    "first",
    1,
  );

  const second = decl(
    "second.js",
    "second",
    1,
  );

  const owner = {
    ...project({
      "a.js": [target],
      "first.js": [first],
      "second.js": [second],
    }),
    repo: "owner",
    chunkMap: {
      chunks: [target, first, second].map((declaration, index) => ({
        file: ["a.js", "first.js", "second.js"][index]!,
        symbol: declaration.symbol,
        line: 1,
        span_start: 0,
        span_end: 1,
        text: declaration.name,
        embedding: [1, 0],
      })),
    },
  };

  const consumer = {
    ...project({
      "use.js": [
        fact(
          "use.js",
          "call",
          "foo",
          1,
          {
            origin: { repo: "owner", file: "a.js", symbol: target.symbol },
          },
        ),
      ],
    }),
    repo: "consumer",
  };

  const graph = indexFromMaps([owner, consumer], { root: "/fixture" });

  const text = await runCardTool(
    graph,
    "callers",
    { queries: [{ repo: "owner", file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /callers=1 files=1/);
  assert.match(text, /similar hints \(bounded; not consumers\)/);
  assert.match(text, /^ similar first\.js /m);
  assert.match(text, /^ similar second\.js /m);

  assert.equal(
    (text.match(/\bowner\b/g) ?? []).length,
    2,
    text,
  );

  assert.equal(
    (text.match(/^repo consumer$/gm) ?? []).length,
    1,
    text,
  );

  assert.ok(text.indexOf("similar hints") < text.indexOf("\nrepo consumer\n"));
});
