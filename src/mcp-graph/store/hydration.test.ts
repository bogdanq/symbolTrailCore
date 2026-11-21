/** Общий загрузчик изолирует соединения, кэширует промахи и сохраняет ошибки. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { indexFromMaps } from "../load.ts";
import { batchGraph, withSqlGraph } from "../facts-query/batch-read/fixture.ts";
import {
  declFactBySymbol,
  nameForSymbol,
  prefetchDeclarations,
  prefetchSymbolNames,
  withQueryRead,
} from "./index.ts";

it("prefetches graphs without index.db and keeps identical addresses in separate databases isolated", async () => {
  const first = batchGraph();
  const second = batchGraph();
  second.factsMap["a.js"]!.facts[0]!.name = "other";
  const symbol = first.factsMap["a.js"]!.facts[0]!.symbol;

  await withSqlGraph(first, async (one) => {
    await withSqlGraph(second, async (two) => {
      const firstGraph = one.index.graphs[0]!;
      const secondGraph = two.index.graphs[0]!;
      secondGraph.repo = "other";

      const source = indexFromMaps([firstGraph, secondGraph], {
        root: "/batch",
      });

      withQueryRead(() => {
        const targets = [
          { file: "a.js", symbol },
          { file: "a.js", symbol: "missing" },
        ];

        prefetchDeclarations(
          source,
          ["app", "other"].flatMap((repo) =>
            targets.map((target) => ({ ...target, repo })),
          ),
        );

        prefetchSymbolNames(firstGraph, targets);
        prefetchSymbolNames(secondGraph, targets);
        const count = one.reads.length + two.reads.length;

        for (const [graph, expected] of [
          [firstGraph, "run"],
          [secondGraph, "other"],
        ] as const) {
          assert.equal(
            declFactBySymbol(
              graph,
              "a.js",
              symbol,
            )?.name,
            expected,
          );

          assert.equal(
            nameForSymbol(
              graph,
              "a.js",
              symbol,
            ),
            expected,
          );

          assert.equal(
            declFactBySymbol(
              graph,
              "a.js",
              "missing",
            ),
            undefined,
          );

          assert.equal(
            nameForSymbol(
              graph,
              "a.js",
              "missing",
            ),
            undefined,
          );

          prefetchDeclarations(graph, targets);
          prefetchSymbolNames(graph, targets);
        }

        assert.equal(one.reads.length + two.reads.length, count);
      });

      const count = one.reads.length;

      withQueryRead(() => {
        assert.equal(
          declFactBySymbol(
            firstGraph,
            "a.js",
            symbol,
          )?.name,
          "run",
        );

        assert.equal(
          nameForSymbol(
            firstGraph,
            "a.js",
            symbol,
          ),
          "run",
        );
      });

      assert.equal(one.reads.length, count + 2);
    });
  });
});

it("does not turn a failed declaration batch into cached misses", async () => {
  const graph = batchGraph();
  const symbol = graph.factsMap["a.js"]!.facts[0]!.symbol;

  await withSqlGraph(graph, async ({ index, db }) => {
    const sqlGraph = index.graphs[0]!;
    const target = { file: "a.js", symbol };
    const prepare = db.prepare;
    const failure = new Error("read failed");

    withQueryRead(() => {
      db.prepare = (() => {
        throw failure;
      }) as typeof db.prepare;

      try {
        assert.throws(
          () => prefetchDeclarations(sqlGraph, [target]),
          (error) => error === failure,
        );
      }

      finally {
        db.prepare = prepare;
      }

      prefetchDeclarations(sqlGraph, [target]);

      assert.equal(
        declFactBySymbol(
          sqlGraph,
          "a.js",
          symbol,
        )?.name,
        "run",
      );
    });
  });
});
