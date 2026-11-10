import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "./dispatch.ts";
import { withFiles } from "./facts-query/card/fixture.ts";
import { indexFromMaps } from "./load.ts";
import { graphFromSources, part, replay } from "./prepared-delivery/fixture.ts";

it("keeps source pointers and exact offsets in repository-grouped callers tails", () => {
  const sources = {
    "target.js": "function target() {}\n",
    "uses.js": [
      "function consumer() {",
      "  target();",
      `  return '${"x".repeat(32_000)}BODY_END';`,
      "}",
    ].join("\n"),
  };

  const files = Object.fromEntries(
    ["left", "right"].flatMap((repo) =>
      Object.entries(sources).map(([file, code]) => [`${repo}/${file}`, code]),
    ),
  );

  return withFiles(files, async (root) => {
    const graphs = ["left", "right"].map((repo) => {
      const graph = graphFromSources(`${root}/${repo}`, sources);

      for (const fact of graph.factsMap["uses.js"]!.facts) {
        if (fact.origin) fact.origin.repo = "left";
      }

      return { ...graph, repo };
    });

    const graph = indexFromMaps(graphs, { root });

    let reply = await runCardTool(
      graph,
      "callers",
      { queries: [{ repo: "left", file: "target.js", symbol: "target" }] },
    );

    const fragments: { start: number; heading: string }[] = [];
    let complete = "";

    for (;;) {
      const fragment = part(reply);

      assert.equal(fragment.start, complete.length);
      fragments.push({ start: fragment.start, heading: reply.split("\n")[0]! });
      complete += fragment.body;

      if (!fragment.next) break;

      assert.ok(fragments.length < 20);
      reply = await replay(graph, fragment.next);
    }

    assert.equal((complete.match(/^source uses\.js:1-4$/gm) ?? []).length, 1);
    assert.equal((complete.match(/^  source uses\.js:1-4$/gm) ?? []).length, 1);

    let sourceTails = 0;
    let splitLines = 0;
    let indentedTails = 0;

    for (const fragment of fragments) {
      const prefix = complete.slice(0, fragment.start);
      const lineStart = prefix.lastIndexOf("\n") + 1;
      const lineEnd = complete.indexOf("\n", fragment.start);

      const current = complete.slice(
        lineStart,
        lineEnd < 0 ? undefined : lineEnd,
      );

      const line = prefix.split("\n").length;
      const column = fragment.start - lineStart;

      assert.ok(
        fragment.heading.includes(` · line ${line} · column ${column}`),
        fragment.heading,
      );

      if (!/^(?:  )?\d+  /.test(current)) continue;

      sourceTails++;

      if (column > 0) splitLines++;

      if (/^  \d+  /.test(current)) indentedTails++;

      assert.match(fragment.heading, / · source uses\.js:1-4$/);
    }

    assert.ok(sourceTails >= 2, String(sourceTails));
    assert.ok(splitLines >= 2, String(splitLines));
    assert.ok(indentedTails >= 1, String(indentedTails));
  });
});
