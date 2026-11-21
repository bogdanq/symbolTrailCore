import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../code-index/lang/index.ts";
import { runCardTool } from "../../dispatch.ts";
import { graphFromMaps } from "../../load.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { withFiles } from "../card/fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`batches exact export declarations while ranking imported definitions (${extension})`, () => {
    const sources: Record<string, string> = {
      [`helper.${extension}`]: [
        "export function helper() {",
        "  return 1;",
        "}",
        "",
      ].join("\n"),
    };

    const consumers: string[] = [];

    for (let index = 0; index < 25; index++) {
      const file = `file${index}.${extension}`;

      sources[file] = [
        `import { helper } from "./helper.${extension}";`,
        "",
        "export function run() {",
        "  return helper();",
        "}",
        "",
      ].join("\n");

      consumers.push(
        `import { run as run${index} } from "./${file}";`,
        `run${index}();`,
        "",
      );
    }

    sources[`use.${extension}`] = consumers.join("\n");

    return withFiles(sources, async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      graph.repo = "app";
      graph.gitMap = { commits: {}, blame: {}, decl_lines: {}, sha_points: {} };
      graph.issueMap = { issues: {}, commit_issue: {} };
      graph.chunkMap = { chunks: [] };

      for (let index = 0; index < 25; index++) {
        const node = fileMap[`file${index}.${extension}`]!;

        assert.equal(typeof node.exports.run!.offset, "number");
        assert.ok(node.in.some((edge) => edge.kind === "import"));
      }

      await withSqlGraph(graph, async ({ index, reads }) => {
        const args = { queries: [{ name: "run", raw: true, more: "all" }] };

        const expected = await runCardTool(
          graph,
          "find",
          args,
        );

        assert.equal(
          await runCardTool(
            index,
            "find",
            args,
          ),
          expected,
        );

        const fullFiles = reads.filter((sql) =>
          /WHERE f\.repo = \? AND f\.file = \?\s+ORDER BY f\.id/.test(sql),
        );

        assert.equal(
          fullFiles.length,
          0,
          "ranking loads complete fact files",
        );

        assert.ok(reads.length <= 35, `${reads.length} SQL executions`);
      });
    });
  });
}
