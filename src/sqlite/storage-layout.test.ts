/** Числовые адреса сохраняют прежнее текстовое представление фактов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap, sqlFactsOfFile, writeRepo } from "./store.ts";
import { storageFixture } from "./test/storage.ts";

it("хранит повторные строковые адреса общими ID и возвращает прежние факты", () => {
  const db = openIndex(":memory:");
  const maps = storageFixture();

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "one", configuration: {} },
    );

    assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, "папка/модуль.ts"),
      maps.factsMap["папка/модуль.ts"]!.facts,
    );

    const stored = db
      .prepare(
        `
      SELECT typeof(file_id) AS file_type, typeof(symbol_id) AS symbol_type,
             parent_id, in_function_id, origin_symbol_id, binding_symbol_id
      FROM fact_data WHERE role = 'call'
    `,
      )
      .get() as Record<string, unknown>;

    assert.equal(stored.file_type, "integer");
    assert.equal(stored.symbol_type, "integer");
    assert.equal(stored.parent_id, stored.in_function_id);
    assert.equal(stored.parent_id, stored.origin_symbol_id);
    assert.equal(stored.parent_id, stored.binding_symbol_id);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    const identities = db.prepare("SELECT id FROM fact ORDER BY id").all();
    const expected = structuredClone(maps);

    expected.factsMap["папка/модуль.ts"]!.facts[1]!.origin = {
      file: "внешний.ts",
      symbol: "внешний.ts///новая/function",
      repo: "другой",
    };

    writeRepo(
      db,
      "app",
      expected,
      { root: "/app", at: "two", configuration: {} },
      {
        files: [],
        resolve: ["папка/модуль.ts"],
        edges: [],
        exports: [],
        blame: [],
      },
    );

    assert.deepEqual(
      db.prepare("SELECT id FROM fact ORDER BY id").all(),
      identities,
    );

    assert.deepEqual(readFactsMap(db, "app"), expected.factsMap);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});
