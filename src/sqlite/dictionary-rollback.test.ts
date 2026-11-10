/** Откат записи восстанавливает словарь, факты и публикацию одной транзакцией. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFactsMap,
  readPublication,
  writeRepo,
} from "./store.ts";
import {
  FILE,
  fixture,
  plan,
  save,
  identities,
  assertNeighbor,
} from "./test/dictionary.ts";
import { storageFixture, renamedStorageFixture } from "./test/storage.ts";

it("ошибка публикации откатывает очистку словаря и позволяет повторить файловую замену", () => {
  const db = openIndex(":memory:");
  const original = fixture("before");
  const neighbor = fixture();

  try {
    save(
      db,
      "app",
      original,
    );

    save(
      db,
      "other",
      neighbor,
    );

    const strings = db
      .prepare("SELECT id, value FROM fact_string ORDER BY id")
      .all();

    const before = identities(db, "other");
    const publication = readPublication(db);
    const changed = fixture("changed");

    db.exec(`
      CREATE TRIGGER reject_publication BEFORE UPDATE ON index_publication
      BEGIN
        SELECT RAISE(ABORT, 'publication interrupted');
      END;
    `);

    assert.throws(
      () =>
        save(
          db,
          "app",
          changed,
          plan([FILE]),
        ),
      /publication interrupted/,
    );

    assert.deepEqual(
      db.prepare("SELECT id, value FROM fact_string ORDER BY id").all(),
      strings,
    );

    assert.equal(readPublication(db), publication);
    assert.deepEqual(readFactsMap(db, "app"), original.factsMap);

    assertNeighbor(
      db,
      neighbor,
      before,
    );

    db.exec("DROP TRIGGER reject_publication");

    save(
      db,
      "app",
      changed,
      plan([FILE]),
    );

    assert.deepEqual(readFactsMap(db, "app"), changed.factsMap);
    assert.notEqual(readPublication(db), publication);

    assertNeighbor(
      db,
      neighbor,
      before,
    );
  }

  finally {
    db.close();
  }
});

it("ошибка полной замены откатывает очистку словаря вместе с фактами", () => {
  const db = openIndex(":memory:");
  const original = storageFixture();
  const exec = db.exec.bind(db);
  const failure = new Error("analysis interrupted");

  try {
    writeRepo(
      db,
      "app",
      original,
      { root: "/app", at: "one", configuration: {} },
    );

    const strings = db
      .prepare("SELECT id, value FROM fact_string ORDER BY id")
      .all();

    const publication = readPublication(db);

    db.exec = (sql: string) => {
      if (sql === "ANALYZE fact_data") throw failure;

      return exec(sql);
    };

    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          renamedStorageFixture(),
          { root: "/app", at: "two", configuration: {} },
        ),
      (error) => error === failure,
    );

    assert.deepEqual(
      db.prepare("SELECT id, value FROM fact_string ORDER BY id").all(),
      strings,
    );

    assert.deepEqual(readFactsMap(db, "app"), original.factsMap);
    assert.equal(readPublication(db), publication);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    db.exec = exec;

    const changed = renamedStorageFixture();

    writeRepo(
      db,
      "app",
      changed,
      { root: "/app", at: "three", configuration: {} },
    );

    assert.deepEqual(readFactsMap(db, "app"), changed.factsMap);
  }

  finally {
    db.exec = exec;
    db.close();
  }
});
