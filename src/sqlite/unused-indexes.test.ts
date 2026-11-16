/** Индексы dead добавляются совместимо, читатель прежней базы сохраняет результат. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  openIndexRead,
  readPublication,
  sqlUnusedDecls,
  writeRepo,
} from "./store.ts";
import { planFixture } from "./test/address-plans.ts";

it("сохраняет чтение dead до и после добавления адресных индексов", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dead-read-indexes-"));
  const file = path.join(root, "index.sqlite");
  let db = openIndex(file);

  try {
    writeRepo(
      db,
      "app",
      planFixture().maps,
      { root: "/app", at: "one" },
    );

    const revision = readPublication(db);

    const expected = sqlUnusedDecls(
      db,
      "app",
      ["a.ts"],
      true,
    );

    db.exec("DROP INDEX file_edge_target; DROP INDEX export_decl_target;");
    db.close();
    const reader = openIndexRead(file);

    try {
      assert.deepEqual(
        sqlUnusedDecls(
          reader,
          "app",
          ["a.ts"],
          true,
        ),
        expected,
      );
    }

    finally {
      reader.close();
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      db = openIndex(file);
      assert.equal(readPublication(db), revision);

      assert.deepEqual(
        db
          .prepare<[], { name: string }>(
            `SELECT name FROM sqlite_schema WHERE type = 'index'
             AND name IN ('file_edge_target', 'export_decl_target') ORDER BY name`,
          )
          .all()
          .map((row) => row.name),
        ["export_decl_target", "file_edge_target"],
      );

      assert.deepEqual(
        sqlUnusedDecls(
          db,
          "app",
          ["a.ts"],
          true,
        ),
        expected,
      );

      db.close();
    }
  }

  finally {
    if (db.open) db.close();

    fs.rmSync(root, { recursive: true, force: true });
  }
});
