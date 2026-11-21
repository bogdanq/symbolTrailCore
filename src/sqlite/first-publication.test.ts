/** Первая публикация атомарно создаёт факты и готовые адресные индексы. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { FACT_INDEXES } from "./schema/fact-indexes.ts";
import {
  openIndex,
  openIndexRead,
  readPublication,
  writeRepo,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";

it("показывает читателю первую публикацию вместе со всеми готовыми индексами", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-first-write-"));
  const file = path.join(root, "index.sqlite");
  const db = openIndex(file);
  const reader = openIndexRead(file);
  const exec = db.exec.bind(db);
  let deferred = 0;

  db.exec = (sql: string) => {
    const result = exec(sql);

    if (sql.startsWith("DROP INDEX fact_")) {
      deferred++;

      assert.equal(readPublication(reader), undefined);
      assert.deepEqual(reader.prepare("SELECT id FROM fact").all(), []);

      const indexes = reader
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'fact_data'",
        )
        .all();

      assert.equal(indexes.length, FACT_INDEXES.length);
    }

    return result;
  };

  try {
    writeRepo(
      db,
      "app",
      storageFixture(),
      { root: "/app", at: "one", configuration: {} },
    );

    assert.equal(deferred, FACT_INDEXES.length);
    assert.ok(readPublication(reader));
    assert.equal(reader.prepare("SELECT id FROM fact").all().length, 2);

    const indexes = reader
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'fact_data'",
      )
      .all();

    assert.equal(indexes.length, FACT_INDEXES.length);
  }

  finally {
    reader.close();
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("откатывает данные и индексы при ошибке построения и позволяет повторить запись", () => {
  const db = openIndex(":memory:");
  const exec = db.exec.bind(db);
  const failure = new Error("index creation interrupted");

  db.exec = (sql: string) => {
    if (sql.startsWith("CREATE INDEX fact_name ")) throw failure;

    return exec(sql);
  };

  try {
    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          storageFixture(),
          { root: "/app", at: "one", configuration: {} },
        ),
      (error) => error === failure,
    );

    assert.equal(readPublication(db), undefined);
    assert.deepEqual(db.prepare("SELECT id FROM fact").all(), []);

    assert.equal(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'fact_data'",
        )
        .all().length,
      FACT_INDEXES.length,
    );

    db.exec = exec;

    writeRepo(
      db,
      "app",
      storageFixture(),
      { root: "/app", at: "two", configuration: {} },
    );

    assert.ok(readPublication(db));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});
