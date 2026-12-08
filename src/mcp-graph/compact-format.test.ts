import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "./dispatch.ts";
import { collectDelivery } from "./context-delivery-fixture.ts";
import { graphFromSources } from "./prepared-delivery/fixture.ts";
import { withFiles } from "./facts-query/card/fixture.ts";
import { indexFromMaps } from "./load.ts";

it("keeps source text byte-for-byte in flat numbered blocks under repository headings", () => {
  const lines = [
    "function selected(value = 'a  b') {",
    "\tconst pattern = /a  b/;  ",
    "",
    "  const template = `🙂  ${value}`;\t",
    "  return template + pattern;",
    "}  \t",
  ];

  return withFiles({ "a.js": lines.join("\n") }, async (root) => {
    const graph = indexFromMaps(
      [
        {
          ...graphFromSources(root, { "a.js": lines.join("\n") }),
          repo: "app",
        },
      ],
      { root },
    );

    const text = await collectDelivery(
      graph,
      "context",
      {
        queries: [{ repo: "app", file: "a.js", symbol: "selected" }],
      },
    );

    const start = text.split("\n").indexOf("[SOURCE] a.js");

    assert.ok(start >= 0, text);

    assert.deepEqual(
      text.split("\n").slice(start + 1, start + 1 + lines.length),
      lines.map((line, index) => `${index + 1} ${line}`),
    );

    assert.doesNotMatch(text, /^selection\b/m);
    assert.doesNotMatch(text, /^\s+\[SOURCE\]|^\d+-\d+$/m);
    assert.match(text, /^outgoing 0$/m);
    assert.ok(text.split("\n")[1]?.includes("value = 'a  b'"));
  });
});

it("omits complete selection summaries independently in a mixed batch", async () => {
  const graph = graphFromSources("/missing", {
    "a.js": "function selected() {}\nselected();\nfunction unused() {}",
  });

  const text = await runCardTool(
    graph,
    "context",
    {
      queries: [
        { file: "a.js", symbol: "selected" },
        { file: "a.js", symbol: "unused" },
      ],
    },
  );

  assert.match(text, /^\[1\]\n/m);
  assert.match(text, /^\[2\]\n/m);
  assert.doesNotMatch(text, /^selection\b/m);
  assert.match(text, /^incoming 0 files=\d+$/m);
  assert.match(text, /^incoming 1 files=\d+$/m);
});
