/** Общие привязки остаются достижимы от каждого корня пакетной сводки. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../dispatch.ts";
import { extractFacts } from "../../../code-index/lang/index.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { withFiles } from "../card/fixture.ts";
import { performanceGraph } from "./fixture.ts";

it("keeps shared binding aliases reachable from each declaration in the batch", () => {
  const sources = {
    "a.js": "export function foo() {}\nexport function bar() {}\n",
    "b.js": "const either = flag ? foo : bar;\neither();\n",
  };

  return withFiles(sources, async (root, abs) => {
    const declarations = extractFacts(sources["a.js"], "a.js").facts;
    const bindings = extractFacts(sources["b.js"], "b.js").facts;

    const either = bindings.find(
      (row) => row.role === "decl" && row.name === "either",
    )!;

    for (const row of bindings) {
      const target =
        row.name === "either"
          ? either
          : declarations.find((declaration) => declaration.name === row.name);

      if (row.role === "decl" || !target) continue;

      row.origin = {
        file: row.name === "either" ? "b.js" : "a.js",
        symbol: target.symbol,
      };
    }

    const graph = performanceGraph({
      "a.js": {
        facts: declarations,
        exports: ["foo", "bar"],
        absPath: abs["a.js"],
      },
      "b.js": { facts: bindings, absPath: abs["b.js"] },
    });

    graph.meta.root = root;

    await withSqlGraph(graph, async ({ index }) => {
      const args = { queries: [{ file: "a.js" }] };

      const expected = await runCardTool(
        graph,
        "callers",
        args,
      );

      assert.match(expected, /foo .*fanIn=1/);
      assert.match(expected, /bar .*fanIn=1/);

      assert.equal(
        await runCardTool(
          index,
          "callers",
          args,
        ),
        expected,
      );
    });
  });
});

it("загружает родителей лексических binding пакетом вместо точечных SQL-чтений", () => {
  const count = 45;

  const sources = {
    "a.js": "export function target() {}\n",
    "b.js": Array.from(
      { length: count },
      (_, index) =>
        `function host${index}() { const alias${index} = target; alias${index}(); }`,
    ).join("\n"),
  };

  return withFiles(sources, async (root, abs) => {
    const declarations = extractFacts(sources["a.js"], "a.js").facts;
    const bindings = extractFacts(sources["b.js"], "b.js").facts;
    const target = declarations.find((row) => row.role === "decl")!;

    const aliases = new Map(
      bindings
        .filter((row) => row.role === "decl" && row.name.startsWith("alias"))
        .map((row) => [row.name, row]),
    );

    for (const row of bindings) {
      if (row.role === "decl") continue;

      const declaration =
        row.name === "target" ? target : aliases.get(row.name);

      if (declaration) {
        row.origin = {
          file: row.name === "target" ? "a.js" : "b.js",
          symbol: declaration.symbol,
        };
      }
    }

    const graph = performanceGraph({
      "a.js": { facts: declarations, absPath: abs["a.js"] },
      "b.js": { facts: bindings, absPath: abs["b.js"] },
    });

    graph.meta.root = root;

    await withSqlGraph(graph, async ({ index, reads }) => {
      const args = { queries: [{ file: "a.js", symbol: "target" }] };

      const actual = await runCardTool(
        index,
        "callers",
        args,
      );

      assert.match(actual, /fanIn=45/);
      assert.match(actual, /callers=90 files=1/);

      const pointReads = reads.filter(
        (sql) => sql.includes("f.symbol_id =") && sql.includes("LIMIT 1"),
      );

      assert.ok(pointReads.length <= 1, `${pointReads.length} точечных чтений`);
    });
  });
});
