/** Публичная запись сокращает SQL-вызовы, сохраняя связи и атомарность пакетов. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  sqlFactsOfFile,
  writeRepo,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";
import {
  batchFixture,
  CANDIDATE_COUNT,
  DEFAULT_COUNT,
  FILE,
  META,
  PLAN,
} from "./test/write-batching/fixture.ts";
import "./test/write-batching/limits.ts";

for (const selective of [false, true]) {
  it(`откатывает уже записанные пакеты и позволяет повторить ${selective ? "выборочную" : "полную"} запись`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const { maps, facts } = batchFixture();

    if (selective)
      writeRepo(
        db,
        "app",
        maps,
        META,
      );

    const revision = readPublication(db);
    const invalid = batchFixture();

    invalid.facts.push({
      role: "call",
      name: "invalid",
      symbol: "invalid",
      line: 1000,
      originResolution: { source: "typescript", target: "declaration" },
    });

    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          invalid.maps,
          META,
          selective ? PLAN : null,
        ),
      /CHECK constraint failed/,
    );

    assert.equal(db.inTransaction, false);
    assert.equal(readPublication(db), revision);

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, FILE),
      selective ? facts : [],
    );

    writeRepo(
      db,
      "app",
      maps,
      META,
      selective ? PLAN : null,
    );

    assert.deepEqual(sqlFactsOfFile({ db, repo: "app" }, FILE), facts);

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  });
}

it("сохраняет связи при случайном распределении ROWID на границе 64-битного числа", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const seed = storageFixture();

  const group = seed.factsMap[FILE];
  assert.ok(group);
  group.facts = [{ role: "call", name: "seed", symbol: "seed", line: 1 }];

  writeRepo(
    db,
    "retained",
    seed,
    META,
  );

  db.prepare("UPDATE fact_data SET id = ?").run(BigInt("9223372036854775805"));

  const { maps, firstCall } = batchFixture();

  writeRepo(
    db,
    "app",
    maps,
    META,
  );

  const linked = db
    .prepare<{ symbol: string }, { count: number }>(
      `SELECT COUNT(*) AS count FROM fact_target_candidates c
     JOIN fact_data f ON f.id = c.fact_id
     JOIN fact_string s ON s.id = f.symbol_id
     WHERE f.repo = 'app' AND s.value = @symbol`,
    )
    .get({ symbol: firstCall.symbol });

  assert.equal(linked?.count, CANDIDATE_COUNT);

  assert.deepEqual(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM decl d JOIN fact_data f ON f.id = d.fact_id WHERE f.repo = 'app'",
      )
      .get(),
    { count: DEFAULT_COUNT + 1 },
  );

  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

it("добавляет индекс удаления объявлений в существующую схему без новой публикации", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "decl-line-index-"));
  const file = path.join(root, "index.sqlite");
  let db = openIndex(file);

  try {
    writeRepo(
      db,
      "app",
      batchFixture().maps,
      META,
    );

    const revision = readPublication(db);
    db.exec("DROP INDEX decl_line_file");
    db.close();
    db = openIndex(file);

    assert.equal(readPublication(db), revision);

    const plan = db
      .prepare<[string, string], { detail: string }>(
        "EXPLAIN QUERY PLAN DELETE FROM decl_line WHERE repo = ? AND file = ?",
      )
      .all("app", FILE);

    assert.ok(
      plan.some(
        (row) =>
          row.detail.includes("decl_line_file") &&
          row.detail.includes("file=?"),
      ),
    );
  }

  finally {
    if (db.open) db.close();

    fs.rmSync(root, { recursive: true, force: true });
  }
});
