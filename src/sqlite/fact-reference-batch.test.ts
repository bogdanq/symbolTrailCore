/** Полная запись обновляет каждый адрес один раз и восстанавливает SQL-триггеры. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  sqlFactsOfFile,
  writeRepo,
} from "./store.ts";
import {
  FILE,
  SHARED_ADDRESS,
  FACT_COUNT,
  META,
  sharedReferences,
  observeReferenceUpdates,
  assertReferences,
} from "./test/fact-references.ts";

for (const existingRoot of [false, true]) {
  const stage = existingRoot ? "второго" : "первого";

  it(`обновляет строку один раз при ста фактах ${stage} root с повтором адреса в девяти полях`, () => {
    const db = openIndex(":memory:");
    const maps = sharedReferences();
    const total = FACT_COUNT * (existingRoot ? 2 : 1);

    try {
      if (existingRoot) {
        writeRepo(
          db,
          "retained",
          maps,
          META,
        );
      }

      observeReferenceUpdates(db);

      writeRepo(
        db,
        "app",
        maps,
        META,
      );

      assertReferences(
        db,
        SHARED_ADDRESS,
        total,
      );

      assert.deepEqual(
        db.prepare("SELECT COUNT(*) AS count FROM reference_updates").get(),
        { count: 1 },
      );

      assert.deepEqual(
        sqlFactsOfFile({ db, repo: "app" }, FILE),
        maps.factsMap[FILE]!.facts,
      );

      const stringId = db
        .prepare<{ value: string }, { id: number }>(
          "SELECT id FROM fact_string WHERE value = @value",
        )
        .get({ value: SHARED_ADDRESS })!.id;

      const fileId = db
        .prepare<[], { id: number }>(
          "SELECT id FROM fact_file WHERE repo = 'app'",
        )
        .get()!.id;

      const inserted = db
        .prepare(
          `INSERT INTO fact_data(repo, file_id, line, role, name, symbol_id, in_function_id)
           VALUES ('app', ?, 101, 'call', 'raw', ?, ?)`,
        )
        .run(
          fileId,
          stringId,
          stringId,
        );

      assertReferences(
        db,
        SHARED_ADDRESS,
        total + 1,
      );

      const other = db
        .prepare("INSERT INTO fact_string(value) VALUES ('raw-address')")
        .run();

      db.prepare(
        "UPDATE fact_data SET symbol_id = ?, in_function_id = ? WHERE id = ?",
      ).run(
        other.lastInsertRowid,
        other.lastInsertRowid,
        inserted.lastInsertRowid,
      );

      assertReferences(
        db,
        SHARED_ADDRESS,
        total,
      );

      assertReferences(
        db,
        "raw-address",
        1,
      );

      db.prepare("DELETE FROM fact_data WHERE id = ?").run(
        inserted.lastInsertRowid,
      );

      assertReferences(
        db,
        "raw-address",
        0,
      );

      assert.ok(readPublication(db));
    }

    finally {
      db.close();
    }
  });
}
