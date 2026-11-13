/** Совместимое добавление индекса не требует пересборки или новой публикации. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  readPublication,
  readSchemaVersion,
  SCHEMA_VERSION,
  writeRepo,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";

it("добавляет индекс существующей базе при записи, сохраняя публикацию и данные", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fact-lib-upgrade-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.sqlite");
  const initial = openIndex(file);

  t.after(() => {
    if (initial.open) initial.close();
  });

  const expected = storageFixture();

  writeRepo(
    initial,
    "app",
    expected,
    { root: "/app", at: "before", configuration: {} },
  );

  const publication = readPublication(initial);
  const indexes = ["fact_lib", "fact_decl_repo", "fact_write_repo"];

  for (const name of indexes) initial.exec(`DROP INDEX ${name}`);

  initial.close();
  const reader = openIndexRead(file);
  t.after(() => reader.close());

  for (const name of indexes) {
    assert.equal(
      reader.prepare("SELECT 1 FROM sqlite_schema WHERE name = ?").get(name),
      undefined,
    );
  }

  assert.deepEqual(readFactsMap(reader, "app"), expected.factsMap);

  for (let reopen = 0; reopen < 2; reopen += 1) {
    const writer = openIndex(file);

    try {
      for (const name of indexes) {
        assert.ok(
          writer
            .prepare("SELECT 1 FROM sqlite_schema WHERE name = ?")
            .get(name),
        );
      }

      assert.equal(readSchemaVersion(writer), SCHEMA_VERSION);
      assert.equal(readPublication(writer), publication);
      assert.equal(readPublication(reader), publication);
      assert.deepEqual(readFactsMap(writer, "app"), expected.factsMap);
      assert.deepEqual(writer.prepare("PRAGMA foreign_key_check").all(), []);
    }

    finally {
      writer.close();
    }
  }
});
