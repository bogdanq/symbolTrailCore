/** Пакетное чтение диапазонов владельцев изменённых строк через review. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { writeFileSync } from "node:fs";
import { extractFacts } from "../../../code-index/lang/index.ts";
import { runCardTool } from "../../dispatch.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { fact, withFiles } from "../card/fixture.ts";
import { commit } from "../card/review/tests/fixture.ts";
import { performanceGraph } from "./fixture.ts";

it("selects review owners with one file range read for many changed lines", () => {
  const source = Array.from(
    { length: 40 },
    (_, index) =>
      `export function fn${index}() {\n  const value = 0;\n  return value;\n}\n`,
  ).join("\n");

  return withFiles(
    { "a.js": source, "b.js": "fn0();\n" },
    async (root, abs) => {
      commit(root);
      const declarations = extractFacts(source, "a.js").facts;

      const graph = performanceGraph({
        "a.js": {
          facts: declarations,
          absPath: abs["a.js"],
          exports: declarations
            .filter((row) => row.declKind === "function")
            .map((row) => row.name),
        },
        "b.js": {
          absPath: abs["b.js"],
          facts: [
            fact(
              "b.js",
              "call",
              "fn0",
              1,
              {
                origin: { file: "a.js", symbol: declarations[0]!.symbol },
              },
            ),
          ],
        },
      });

      graph.meta.root = root;

      for (const row of declarations) {
        graph.gitMap!.decl_lines[row.symbol] = {
          symbol: row.symbol,
          file: "a.js",
          line_start: row.line,
          line_end: source.slice(0, row.span_end).split("\n").length,
        };
      }

      await withSqlGraph(graph, async ({ index, reads }) => {
        // Одиночный live-снимок не публикует repo в адресах потребителей.
        delete graph.repo;
        delete index.graphs[0]!.repo;

        writeFileSync(
          abs["a.js"]!,
          source.split("value = 0").join("value = 1"),
        );

        const args = { queries: [{ files: ["a.js"] }] };

        const expected = await runCardTool(
          graph,
          "review",
          args,
        );

        assert.equal(
          await runCardTool(
            index,
            "review",
            args,
          ),
          expected,
        );

        assert.match(expected, /b\.js/);

        assert.equal(
          reads.filter((sql) => sql.includes("FROM decl_line")).length,
          1,
        );
      });
    },
  );
});
