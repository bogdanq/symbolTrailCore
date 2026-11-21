import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  openIndexRead,
  readPublication,
  readRepo,
  sqlFactsOfFile,
  withRepoWriteBatch,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { renamedStorageFixture, storageFixture } from "./test/storage.ts";

const FILE = "папка/модуль.ts";
const META = { root: "/app", at: "one", configuration: {} };
const FULL = { fullRebuild: true };

async function fixture(
  run: (db: IndexDb, reader: IndexDb) => Promise<void>,
): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "full-write-batch-"));
  const file = path.join(root, "index.sqlite");
  const db = openIndex(file);
  const reader = openIndexRead(file);

  try {
    await run(db, reader);
  }

  finally {
    reader.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function indexes(db: IndexDb): string[] {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'fact_data' AND sql IS NOT NULL ORDER BY name",
    )
    .all()
    .map((row) => row.name);
}

function assertDeferredIndexes(db: IndexDb, previous: readonly string[]): void {
  const active = indexes(db);
  assert.equal(active.length, 1);
  assert.ok(active.every((name) => !previous.includes(name)));

  const plan = db
    .prepare<[string, number], { detail: string }>(
      "EXPLAIN QUERY PLAN SELECT 1 FROM fact_data WHERE repo = ? AND file_id = ?",
    )
    .all("first", 1);

  assert.ok(plan.some((row) => row.detail.startsWith("SEARCH fact_data")));
}

function save(db: IndexDb, repo: string, renamed = false): void {
  writeRepo(
    db,
    repo,
    renamed ? renamedStorageFixture() : storageFixture(),
    META,
  );
}

it("строит индексы один раз после всех репозиториев и атомарно публикует полный снимок", async () => {
  await fixture(async (db, reader) => {
    save(db, "first");
    save(db, "second");
    const beforeIndexes = indexes(db);
    const publication = readPublication(reader);
    const analyses: number[] = [];
    const exec = db.exec.bind(db);
    const created: string[] = [];
    const prepare = db.prepare.bind(db);
    const cleanups: string[] = [];

    db.prepare = ((sql: string) => {
      if (
        sql.includes("DELETE FROM candidate_target") ||
        sql.includes("DELETE FROM fact_string INDEXED BY")
      ) {
        assert.deepEqual(indexes(db), beforeIndexes);
        cleanups.push(sql);
      }

      return prepare(sql);
    }) as typeof db.prepare;

    db.exec = (sql: string) => {
      if (sql.startsWith("CREATE INDEX fact_")) {
        assert.equal(
          db.prepare<[], { n: number }>("SELECT count(*) AS n FROM repo").get()!
            .n,
          2,
        );

        created.push(sql);
      }

      return exec(sql);
    };

    await withRepoWriteBatch(
      db,
      async () => {
        save(
          db,
          "first",
          true,
        );

        assertDeferredIndexes(db, beforeIndexes);
        assert.equal(readPublication(db), publication);

        assert.deepEqual(
          readRepo(db, "first")!.factsMap,
          renamedStorageFixture().factsMap,
        );

        await Promise.resolve();

        assert.equal(readPublication(reader), publication);

        assert.deepEqual(
          readRepo(reader, "first")!.factsMap,
          storageFixture().factsMap,
        );

        assert.deepEqual(
          sqlFactsOfFile({ db: reader, repo: "first" }, FILE),
          storageFixture().factsMap[FILE]!.facts,
        );

        save(
          db,
          "second",
          true,
        );

        assertDeferredIndexes(db, beforeIndexes);
        assert.equal(created.length, 0);
      },
      (ms) => analyses.push(ms),
      FULL,
    );

    assert.equal(analyses.length, 1);
    assert.equal(cleanups.length, 2);
    assert.equal(created.length, beforeIndexes.length);
    assert.deepEqual(indexes(db), beforeIndexes);
    assert.notEqual(readPublication(reader), publication);

    for (const repo of ["first", "second"]) {
      assert.deepEqual(
        readRepo(reader, repo)!.factsMap,
        renamedStorageFixture().factsMap,
      );

      assert.deepEqual(
        sqlFactsOfFile({ db: reader, repo }, FILE),
        renamedStorageFixture().factsMap[FILE]!.facts,
      );
    }

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  });
});

it("откатывает все репозитории и кэш после ошибки поздней записи", async () => {
  await fixture(async (db, reader) => {
    save(db, "first");
    save(db, "second");
    const publication = readPublication(db);
    const beforeIndexes = indexes(db);
    const invalid = storageFixture();

    invalid.factsMap[FILE]!.facts.push({
      role: "call",
      name: "invalid",
      symbol: "invalid",
      line: 3,
      originResolution: { source: "typescript", target: "declaration" },
    });

    await assert.rejects(
      withRepoWriteBatch(
        db,
        () => {
          save(
            db,
            "first",
            true,
          );

          assert.deepEqual(
            readRepo(db, "first")!.factsMap,
            renamedStorageFixture().factsMap,
          );

          writeRepo(
            db,
            "second",
            invalid,
            META,
          );
        },
        undefined,
        FULL,
      ),
      /CHECK constraint failed/,
    );

    assert.equal(db.inTransaction, false);
    assert.equal(readPublication(reader), publication);
    assert.deepEqual(indexes(db), beforeIndexes);

    for (const repo of ["first", "second"]) {
      assert.deepEqual(readRepo(db, repo)!.factsMap, storageFixture().factsMap);

      assert.deepEqual(
        sqlFactsOfFile({ db: reader, repo }, FILE),
        storageFixture().factsMap[FILE]!.facts,
      );
    }

    save(
      db,
      "first",
      true,
    );

    assert.deepEqual(
      readRepo(db, "first")!.factsMap,
      renamedStorageFixture().factsMap,
    );
  });
});

for (const phase of ["CREATE INDEX fact_", "ANALYZE fact_data", "COMMIT"]) {
  it(`восстанавливает данные и индексы при ошибке ${phase}`, async () => {
    await fixture(async (db, reader) => {
      save(db, "first");
      const publication = readPublication(reader);
      const beforeIndexes = indexes(db);
      const exec = db.exec.bind(db);
      const failure = new Error(phase);

      db.exec = (sql: string) => {
        if (sql.startsWith(phase)) throw failure;

        return exec(sql);
      };

      await assert.rejects(
        withRepoWriteBatch(
          db,
          () => {
            save(
              db,
              "first",
              true,
            );

            save(
              db,
              "second",
              true,
            );
          },
          undefined,
          FULL,
        ),
        (error) => error === failure,
      );

      db.exec = exec;
      assert.equal(db.inTransaction, false);
      assert.equal(readPublication(reader), publication);
      assert.deepEqual(indexes(db), beforeIndexes);

      assert.deepEqual(
        readRepo(db, "first")!.factsMap,
        storageFixture().factsMap,
      );

      assert.equal(readRepo(db, "second"), undefined);
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    });
  });
}

it("откатывает полную группу при передаче выборочного плана", async () => {
  await fixture(async (db, reader) => {
    save(db, "first");
    const publication = readPublication(reader);

    await assert.rejects(
      withRepoWriteBatch(
        db,
        () => {
          save(
            db,
            "first",
            true,
          );

          writeRepo(
            db,
            "second",
            storageFixture(),
            META,
            {
              files: [FILE],
              edges: [],
              exports: [],
              blame: [],
            },
          );
        },
        undefined,
        FULL,
      ),
      /выборочн/,
    );

    assert.equal(readPublication(reader), publication);

    assert.deepEqual(
      readRepo(db, "first")!.factsMap,
      storageFixture().factsMap,
    );

    assert.equal(readRepo(db, "second"), undefined);
  });
});

it("перехваченная ошибка записи всё равно запрещает частичную публикацию полной группы", async () => {
  await fixture(async (db, reader) => {
    save(db, "first");
    const publication = readPublication(reader);
    const invalid = storageFixture();

    invalid.factsMap[FILE]!.facts.push({
      role: "call",
      name: "invalid",
      symbol: "invalid",
      line: 3,
      originResolution: { source: "typescript", target: "declaration" },
    });

    await assert.rejects(
      withRepoWriteBatch(
        db,
        () => {
          save(
            db,
            "first",
            true,
          );

          assert.throws(
            () =>
              writeRepo(
                db,
                "second",
                invalid,
                META,
              ),
            /CHECK constraint failed/,
          );
        },
        undefined,
        FULL,
      ),
      /CHECK constraint failed/,
    );

    assert.equal(readPublication(reader), publication);

    assert.deepEqual(
      readRepo(db, "first")!.factsMap,
      storageFixture().factsMap,
    );

    assert.equal(readRepo(db, "second"), undefined);
  });
});

it("вложенные группы используют полную внешнюю транзакцию, пустая группа не публикуется", async () => {
  await fixture(async (db, reader) => {
    const beforeIndexes = indexes(db);
    const publication = readPublication(reader);

    await withRepoWriteBatch(
      db,
      () => {},
      undefined,
      FULL,
    );

    assert.equal(readPublication(reader), publication);

    await withRepoWriteBatch(
      db,
      async () => {
        save(db, "first");

        await withRepoWriteBatch(
          db,
          () => save(db, "second"),
          undefined,
          FULL,
        );

        assertDeferredIndexes(db, beforeIndexes);
        assert.equal(readPublication(reader), publication);
      },
      undefined,
      FULL,
    );

    assert.deepEqual(indexes(db), beforeIndexes);
    assert.notEqual(readPublication(reader), publication);
  });
});

it("наблюдатель завершения получает опубликованный кэш и может начать самостоятельную запись", async () => {
  await fixture(async (db, reader) => {
    save(db, "first");
    readRepo(reader, "first");

    await withRepoWriteBatch(
      db,
      () =>
        save(
          db,
          "first",
          true,
        ),
      () => {
        assert.equal(db.inTransaction, false);

        assert.deepEqual(
          readRepo(reader, "first")!.factsMap,
          renamedStorageFixture().factsMap,
        );

        save(db, "second");
      },
      FULL,
    );

    assert.deepEqual(
      readRepo(reader, "second")!.factsMap,
      storageFixture().factsMap,
    );
  });
});
