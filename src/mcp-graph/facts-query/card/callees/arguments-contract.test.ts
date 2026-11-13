import { sourceRows } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps } from "../../../load.ts";
import { withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps recorded arguments on a singleton callees address page (${extension})`, () => {
    const file = `host.${extension}`;

    const source = [
      "function first(value) { return value; }",
      "function second(value) { return value; }",
      "export function host(before, after) {",
      "  first(before);",
      "  second(after);",
      "}",
    ].join("\n");

    return withFiles({ [file]: source }, async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      setCardLimits(graph, { CALLEES_LIST: 1 });

      const first = await runCardTool(
        graph,
        "callees",
        { queries: [{ file, symbol: "host" }] },
      );

      assert.match(first, /selection\b 0\+1\/2 partial/m);

      const transition = first
        .split("\n")
        .find((line) => line.startsWith("page "));

      assert.ok(transition, first);
      const next = parseMcpCall(transition.slice(5));

      assert.ok(!("error" in next), transition);
      assert.equal(next.tool, "callees");

      const rest = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      assert.doesNotMatch(rest, /^selection\b/m);

      assert.doesNotMatch(
        sourceRows(rest).join("\n"),
        /^3  export function host/m,
      );

      assert.match(
        rest,
        /^\s+host\.[jt]s:5:3 call second\s*\(after\)$/m,
        rest,
      );
    });
  });

  it(`keeps recorded arguments on ungrouped callees leaves (${extension})`, () => {
    const file = `host.${extension}`;

    const source = [
      "function first(value) { return value; }",
      "function second(value) { return value; }",
      "export function host(before, after) {",
      "  first(before);",
      "  first(before);",
      "  second(after);",
      "  first(before);",
      "}",
    ].join("\n");

    return withFiles({ [file]: source }, async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      setCardLimits(graph, { CALLEES_LIST: 2 });

      const first = await runCardTool(
        graph,
        "callees",
        { queries: [{ file, symbol: "host" }] },
      );

      const transition = first
        .split("\n")
        .find((line) => line.startsWith("page "));

      assert.ok(transition, first);
      const next = parseMcpCall(transition.slice(5));

      assert.ok(!("error" in next), transition);

      const rest = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      assert.doesNotMatch(rest, /^selection\b/m);

      assert.doesNotMatch(
        sourceRows(rest).join("\n"),
        /^3  export function host/m,
      );

      assert.match(rest, /^\s+6:3 call second\s+\(after\)$/m);
      assert.match(rest, /^\s+7:3 call first\s+\(before\)$/m);
    });
  });
}
