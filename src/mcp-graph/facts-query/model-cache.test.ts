import { sourceRanges } from "../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../code-index/lang/index.ts";
import { parseMcpCall } from "../cli/parse-call.ts";
import { runCardTool } from "../dispatch.ts";
import { contextCard } from "./card/context/index.ts";
import { project, withFiles } from "./card/fixture.ts";
import { preparedCardCache } from "./card/shared/delivery/prepared-cache.ts";
import { ageCardCache, cardBuildCount } from "./model-cache.ts";

it("invalidates a prepared tail when a direct card read rebuilds its expired model", () => {
  const file = "a.js";
  const source = `function selected() { return '${"x".repeat(16_384)}'; }`;

  const query = {
    file,
    symbol: "selected",
    direction: "outgoing" as const,
    more: undefined,
  };

  return withFiles({ [file]: source }, async (root, absolute) => {
    const graph = project(
      {
        [file]: {
          absPath: absolute[file],
          facts: extractFacts(source, file).facts,
        },
      },
      root,
    );

    graph.meta.version = "direct-model-refresh";

    const first = await runCardTool(
      graph,
      "context",
      { queries: [query] },
    );

    const footer = first.split("\n").find((line) => line.startsWith("page "));

    assert.ok(footer, first.slice(-500));

    const request = parseMcpCall(footer.slice(5));

    assert.ok(!("error" in request), footer);

    const expected = await runCardTool(
      graph,
      request.tool,
      request.args,
    );

    const modelBuilds = cardBuildCount(graph);

    ageCardCache(graph, 0);

    assert.deepEqual(sourceRanges(contextCard(graph, query), "a.js"), [
      "source a.js:1-1",
    ]);

    assert.equal(cardBuildCount(graph) - modelBuilds, 1);

    const before = preparedCardCache.stats();

    assert.equal(
      await runCardTool(
        graph,
        request.tool,
        request.args,
      ),
      expected,
    );

    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.equal(preparedCardCache.stats().hits - before.hits, 0);
  });
});
