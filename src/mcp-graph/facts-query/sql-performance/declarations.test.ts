/** Пакетное ранжирование и сводки объявлений через публичные MCP-карты. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../dispatch.ts";
import { ageCardCache } from "../model-cache.ts";
import { batchGraph, withSqlGraph } from "../batch-read/fixture.ts";
import { decl, fact } from "../card/fixture.ts";
import { performanceGraph } from "./fixture.ts";

it("ranks find declarations without resolving names or reading unused bodies per hit", async () => {
  const graph = batchGraph();

  await withSqlGraph(graph, async ({ index, reads }) => {
    const args = { queries: [{ name: "run", raw: true, more: "all" }] };

    const expected = await runCardTool(
      graph,
      "find",
      args,
    );

    const actual = await runCardTool(
      index,
      "find",
      args,
    );

    assert.equal(actual, expected);
    assert.equal(reads.filter((sql) => sql.includes("f.name = ?")).length, 1);

    assert.equal(reads.filter((sql) => sql.includes("f.parent = ?")).length, 0);

    assert.ok(reads.length <= 20, `${reads.length} SQL executions`);
  });
});

it("summarizes exported declarations in batches on cold and expired callers models", async () => {
  const declarations = Array.from({ length: 205 }, (_, index) =>
    decl(
      "a.js",
      `fn${index}`,
      index + 1,
    ),
  );

  const graph = performanceGraph({
    "a.js": {
      facts: declarations,
      exports: declarations.map((row) => row.name),
    },
  });

  graph.repo = "app";

  await withSqlGraph(graph, async ({ index, reads }) => {
    const args = { queries: [{ file: "a.js", more: "all" }] };

    const expected = await runCardTool(
      graph,
      "callers",
      args,
    );

    for (const expired of [false, true]) {
      if (expired) ageCardCache(index, 0);

      reads.length = 0;

      assert.equal(
        await runCardTool(
          index,
          "callers",
          args,
        ),
        expected,
      );

      assert.ok(reads.length <= 12, `${reads.length} SQL executions`);
    }
  });
});

it("batches type members and pass-through lookups across exported types", async () => {
  const declarations = Array.from({ length: 205 }, (_, index) =>
    decl(
      "a.js",
      `Type${index}`,
      index + 1,
      { declKind: "type" },
    ),
  );

  const graph = performanceGraph({
    "a.js": {
      facts: declarations.flatMap((type, index) => [
        type,
        decl(
          "a.js",
          `method${index}`,
          index + 206,
          {
            declKind: "method",
            parent: type.symbol,
          },
        ),
      ]),
      exports: declarations.map((row) => row.name),
    },
  });

  await withSqlGraph(graph, async ({ index, reads }) => {
    const args = { queries: [{ file: "a.js", more: "all" }] };

    const expected = await runCardTool(
      graph,
      "callers",
      args,
    );

    assert.equal(
      await runCardTool(
        index,
        "callers",
        args,
      ),
      expected,
    );

    assert.ok(reads.length <= 20, `${reads.length} SQL executions`);
  });
});

it("preserves type preference when exported type and callable declarations share a name and line", async () => {
  const type = decl(
    "a.js",
    "Foo",
    1,
    { declKind: "type" },
  );

  const callable = decl(
    "a.js",
    "Foo",
    1,
  );

  const graph = performanceGraph({
    "a.js": { facts: [type, callable], exports: ["Foo"] },
    "b.js": Array.from({ length: 5 }, (_, index) =>
      fact(
        "b.js",
        "call",
        "Foo",
        index + 1,
        {
          origin: { file: "a.js", symbol: callable.symbol },
        },
      ),
    ),
  });

  await withSqlGraph(graph, async ({ index }) => {
    const args = { queries: [{ file: "a.js" }] };

    const expected = await runCardTool(
      graph,
      "callers",
      args,
    );

    assert.match(expected, /Foo type fanIn=0/);
    assert.match(expected, /Foo function fanIn=0/);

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
