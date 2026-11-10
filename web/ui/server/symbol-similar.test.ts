import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { parsePageQuery } from "./page.ts";
import { readSimilar } from "./symbol-similar.ts";

it("continues KNN past ten, includes filtering in k and resolves tied distances by chunk id", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec("INSERT INTO repo (name, root, at) VALUES ('a', '/a', '')");
    const embedding = new Float32Array(768);
    embedding[0] = 1;
    const vector = Buffer.from(embedding.buffer);

    const insertFile = db.prepare(
      "INSERT INTO file (repo, id, abs_path, tag, size) VALUES ('a', ?, ?, ?, 1)",
    );

    const insertChunk = db.prepare(
      "INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text) VALUES ('a', ?, ?, 1, 0, 1, '')",
    );

    const insertVec = db.prepare(
      "INSERT INTO chunk_vec (chunk_id, repo, embedding) VALUES (?, 'a', ?)",
    );

    const ids: number[] = [];

    for (let index = 0; index < 40; index += 1) {
      const file = `${index}.js`;

      insertFile.run(
        file,
        `/a/${file}`,
        index > 0 && index < 15 ? "test" : null,
      );

      const chunk = insertChunk.run(file, "foo");
      insertVec.run(BigInt(chunk.lastInsertRowid), vector);

      if (index >= 15) ids.push(Number(chunk.lastInsertRowid));
    }

    const all: number[] = [];

    for (let page = 0; page < 4; page += 1) {
      const result = readSimilar(
        db,
        "a",
        "0.js",
        "foo",
        parsePageQuery(
          new URLSearchParams({ pageSize: "7", page: String(page) }),
        ),
      );

      assert.equal(result.hasVector, true);
      assert.equal(result.total, 25);
      all.push(...result.items.map((item) => item.id));
    }

    assert.deepEqual(all, ids);
    assert.equal(new Set(all).size, 25);

    const missing = readSimilar(
      db,
      "a",
      "missing.js",
      "foo",
      parsePageQuery(new URLSearchParams()),
    );

    assert.equal(missing.hasVector, false);
    assert.deepEqual(missing.items, []);
  }

  finally {
    db.close();
  }
});

it("continues beyond the sqlite-vec KNN limit and orders large tied groups exactly", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(`INSERT INTO repo (name, root, at) VALUES ('a', '/a', '');
      INSERT INTO file (repo, id, abs_path, size) VALUES ('a', 'a.js', '/a/a.js', 1);`);

    const chunk = db.prepare(
      "INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text) VALUES ('a', 'a.js', ?, 1, 0, 1, '')",
    );

    const vector = db.prepare(
      "INSERT INTO chunk_vec (chunk_id, repo, embedding) VALUES (?, 'a', ?)",
    );

    const embedding = new Float32Array(768);
    embedding[0] = 1;
    const bytes = Buffer.from(embedding.buffer);

    db.transaction(() => {
      for (let index = 0; index < 5001; index += 1) {
        const row = chunk.run(`fn${index}`);
        vector.run(BigInt(row.lastInsertRowid), bytes);
      }
    })();

    const query = parsePageQuery(
      new URLSearchParams({ pageSize: "50", page: "99" }),
    );

    const last = readSimilar(
      db,
      "a",
      "a.js",
      "fn0",
      query,
    );

    assert.equal(last.total, 5000);
    assert.equal(last.items.length, 50);
    assert.equal(last.items[0]?.id, 4952);
    assert.equal(last.items.at(-1)?.id, 5001);

    const first = readSimilar(
      db,
      "a",
      "a.js",
      "fn0",
      { ...query, page: 0 },
    );

    assert.deepEqual(
      first.items.map((item) => item.id),
      Array.from({ length: 50 }, (_, index) => index + 2),
    );
  }

  finally {
    db.close();
  }
});
