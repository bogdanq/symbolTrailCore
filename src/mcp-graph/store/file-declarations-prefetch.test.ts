/** Публичные операции чтения сохраняют кэш и ошибки на границах SQL-пакетов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  batchGraph,
  POINT_COUNT,
  withSqlGraph,
} from "../facts-query/batch-read/fixture.ts";
import { decl, project } from "../facts-query/card/fixture.ts";
import { indexFromMaps } from "../load.ts";
import {
  declFactBySymbol,
  exportDeclarationsOf,
  prefetchFileDeclarations,
  withQueryRead,
} from "./index.ts";

it("shares prefetched declarations and empty files within one read only", async () => {
  const graph = batchGraph();
  const first = graph.factsMap["a.js"]?.facts[0];
  const empty = project({ "empty.js": [] });

  Object.assign(graph.fileMap, empty.fileMap);
  Object.assign(graph.factsMap, empty.factsMap);

  assert.ok(first);

  await withSqlGraph(graph, async ({ index, reads }) => {
    const sqlGraph = index.graphs[0];

    assert.ok(sqlGraph);

    const targets = [{ file: "a.js" }, { file: "empty.js" }];

    withQueryRead(() => {
      prefetchFileDeclarations(index, targets);
      const count = reads.length;

      assert.equal(exportDeclarationsOf(sqlGraph, "a.js").length, POINT_COUNT);
      assert.deepEqual(exportDeclarationsOf(sqlGraph, "empty.js"), []);

      assert.equal(
        declFactBySymbol(
          sqlGraph,
          "a.js",
          first.symbol,
        )?.name,
        first.name,
      );

      prefetchFileDeclarations(index, targets);
      assert.equal(reads.length, count);
    });

    const count = reads.length;

    withQueryRead(() => prefetchFileDeclarations(index, targets));
    assert.equal(reads.length, count + 1);
  });
});

it("isolates file batches for identical SQL addresses in different databases", async () => {
  const first = batchGraph();
  const second = batchGraph();
  const other = second.factsMap["a.js"]?.facts[0];

  assert.ok(other);
  other.name = "other";

  await withSqlGraph(first, async (one) => {
    await withSqlGraph(second, async (two) => {
      const firstGraph = one.index.graphs[0];
      const secondGraph = two.index.graphs[0];

      assert.ok(firstGraph);
      assert.ok(secondGraph);
      secondGraph.repo = "other";

      const source = indexFromMaps([firstGraph, secondGraph], {
        root: "/batch",
      });

      withQueryRead(() => {
        prefetchFileDeclarations(source, [
          { file: "a.js", repo: "app" },
          { file: "a.js", repo: "other" },
        ]);

        const count = one.reads.length + two.reads.length;

        assert.equal(exportDeclarationsOf(firstGraph, "a.js")[0]?.name, "run");

        assert.equal(
          exportDeclarationsOf(secondGraph, "a.js")[0]?.name,
          "other",
        );

        assert.equal(one.reads.length + two.reads.length, count);
      });
    });
  });
});

it("does not publish partial declarations when a later SQL batch fails", async () => {
  const graph = batchGraph();

  const targets = Array.from({ length: 201 }, (_, index) => ({
    file: `file${index}.js`,
  }));

  const files = project(
    Object.fromEntries(
      targets.map(({ file }) => [
        file,
        [
          decl(
            file,
            "target",
            1,
          ),
        ],
      ]),
    ),
  );

  Object.assign(graph.fileMap, files.fileMap);
  Object.assign(graph.factsMap, files.factsMap);

  await withSqlGraph(graph, async ({ index, db, reads }) => {
    const sqlGraph = index.graphs[0];

    assert.ok(sqlGraph);

    const prepare = db.prepare;
    const failure = new Error("later declaration batch failed");
    let batches = 0;

    withQueryRead(() => {
      db.prepare = ((sql: string) => {
        if (sql.includes("WITH selected(repo, file)") && ++batches === 2)
          throw failure;

        return prepare.call(db, sql);
      }) as typeof db.prepare;

      try {
        assert.throws(
          () => prefetchFileDeclarations(index, targets),
          (error) => error === failure,
        );
      }

      finally {
        db.prepare = prepare;
      }

      prefetchFileDeclarations(index, targets);
      const count = reads.length;

      for (const { file } of targets) {
        const declarations = exportDeclarationsOf(sqlGraph, file);

        assert.equal(declarations.length, 1);
        assert.equal(declarations[0]?.name, "target");
      }

      assert.equal(reads.length, count);
    });
  });
});
