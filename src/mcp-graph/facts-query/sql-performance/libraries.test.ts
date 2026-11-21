/** Каталог библиотек разделяется срезами одного чтения, но не снимками и базами. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  sqlFactsOfFile,
  writeRepo,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { withQueryRead } from "../../store/index.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { fact } from "../card/fixture.ts";
import { performanceGraph } from "./fixture.ts";

function libraryGraph(pkg = "external") {
  const graph = performanceGraph(
    Object.fromEntries(
      ["a.js", "b.js"].map((file, index) => [
        file,
        [
          fact(
            file,
            "call",
            "invoke",
            1,
            { lib: { pkg, name: `fn${index}`, i: index } },
          ),
        ],
      ]),
    ),
  );

  graph.libs = [0, 1].map((index) => ({ pkg, name: `fn${index}` }));

  return graph;
}

function readLibrary(db: IndexDb, file: string) {
  return sqlFactsOfFile({ db, repo: "app" }, file)[0]!.lib;
}

const CATALOG_SQL =
  "SELECT repo, pkg, name, signature, version, symbol FROM lib";

it("читает каталог один раз для вложенных и асинхронных срезов снимка", async () => {
  const graph = libraryGraph();

  await withSqlGraph(graph, async ({ db, reads }) => {
    await withQueryRead(async () => {
      assert.deepEqual(readLibrary(db, "a.js"), {
        pkg: "external",
        name: "fn0",
        i: 0,
      });

      await Promise.resolve();

      withQueryRead(() => {
        assert.deepEqual(readLibrary(db, "b.js"), {
          pkg: "external",
          name: "fn1",
          i: 1,
        });
      });
    });

    assert.equal(reads.filter((sql) => sql.includes(CATALOG_SQL)).length, 1);

    const updated = libraryGraph();
    updated.libs = [{ pkg: "external", name: "fn1" }];

    for (const entry of Object.values(updated.factsMap)) {
      entry.facts[0]!.lib = { pkg: "external", name: "fn1", i: 0 };
    }

    writeRepo(
      db,
      "app",
      {
        fileMap: updated.fileMap,
        factsMap: updated.factsMap,
        gitMap: updated.gitMap!,
        issueMap: updated.issueMap!,
        chunkMap: updated.chunkMap!,
        libs: updated.libs,
      },
      { root: "/app", at: "two" },
    );

    reads.length = 0;

    withQueryRead(() => {
      assert.deepEqual(readLibrary(db, "a.js"), {
        pkg: "external",
        name: "fn1",
        i: 0,
      });
    });

    assert.equal(reads.filter((sql) => sql.includes(CATALOG_SQL)).length, 1);
  });
});

it("разделяет одинаковые имена репозиториев на разных соединениях", async () => {
  await withSqlGraph(libraryGraph("first"), async (first) => {
    await withSqlGraph(libraryGraph("second"), async (second) => {
      withQueryRead(() => {
        assert.equal(readLibrary(first.db, "a.js")?.i, 0);
        assert.equal(readLibrary(second.db, "a.js")?.i, 0);
        assert.equal(readLibrary(first.db, "b.js")?.i, 1);
        assert.equal(readLibrary(second.db, "b.js")?.i, 1);
      });

      for (const { reads } of [first, second]) {
        assert.equal(
          reads.filter((sql) => sql.includes(CATALOG_SQL)).length,
          1,
        );
      }
    });
  });
});

it("повторяет загрузку каталога после ошибки в том же чтении", async () => {
  await withSqlGraph(libraryGraph(), async ({ db }) => {
    const prepare = db.prepare.bind(db);
    const failure = new Error("catalog read failed");
    let fail = true;

    db.prepare = ((sql: string) => {
      const statement = prepare(sql);

      if (sql.includes(CATALOG_SQL)) {
        const all = statement.all.bind(statement);

        statement.all = (...parameters: unknown[]) => {
          if (fail) {
            fail = false;

            throw failure;
          }

          return all(...parameters);
        };
      }

      return statement;
    }) as typeof db.prepare;

    withQueryRead(() => {
      assert.throws(
        () => readLibrary(db, "a.js"),
        (error) => error === failure,
      );

      assert.equal(readLibrary(db, "a.js")?.i, 0);
    });
  });
});
