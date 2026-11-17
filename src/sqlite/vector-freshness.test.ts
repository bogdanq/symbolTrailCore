/** Поздние embeddings не заменяют векторы уже изменённого текста. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  hasVectorSearch,
  openIndex,
  readPublication,
  readRepo,
  writeChunkVectors,
  writeRepo,
} from "./store.ts";
import { sqlRefactorMaps } from "./test/sql-refactor.ts";

const EMBEDDING = Array.from({ length: 768 }, (_, index) =>
  Number(index === 0),
);

for (const symbol of [undefined, "a.ts/run"]) {
  it(`отклоняет старый текст ${symbol ?? "файлового чанка"}`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const maps = sqlRefactorMaps(["a.ts"]);

    const old = {
      file: "a.ts",
      symbol,
      line: 1,
      span_start: 0,
      span_end: 3,
      text: "old",
      embedding: EMBEDDING,
    };

    maps.chunkMap.chunks = [old];

    writeRepo(
      db,
      "app",
      maps,
      { root: "/sql-refactor", at: "old" },
    );

    const id = db.prepare("SELECT id FROM chunk").get();
    const fresh = { ...old, text: "new", embedding: EMBEDDING.map((n) => -n) };
    maps.chunkMap.chunks = [fresh];

    writeRepo(
      db,
      "app",
      maps,
      { root: "/sql-refactor", at: "new" },
    );

    assert.deepEqual(db.prepare("SELECT id FROM chunk").get(), id);
    const publication = readPublication(db);

    assert.deepEqual(
      writeChunkVectors(
        db,
        "app",
        [old],
      ),
      {
        written: 0,
        stale: [old],
      },
    );

    assert.equal(readPublication(db), publication);
    const stored = readRepo(db, "app")!.chunkMap.chunks[0];
    assert.equal(stored.text, "new");

    if (hasVectorSearch(db))
      assert.deepEqual(stored.embedding, fresh.embedding);

    assert.equal(db.inTransaction, false);
  });
}

it("считает записанные чанки и возвращает устаревшие и удалённые", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = sqlRefactorMaps(["a.ts"]);

  const chunk = {
    file: "a.ts",
    line: 1,
    span_start: 0,
    span_end: 4,
    text: "body",
  };

  maps.chunkMap.chunks = [chunk, { ...chunk, symbol: "a.ts/run" }];

  writeRepo(
    db,
    "app",
    maps,
    { root: "/sql-refactor", at: "one" },
  );

  const fresh = { ...chunk, embedding: EMBEDDING };
  const stale = { ...fresh, text: "before" };
  const removed = { ...fresh, symbol: "removed" };
  const publication = readPublication(db);

  const result = writeChunkVectors(
    db,
    "app",
    [
      fresh,
      stale,
      removed,
      { ...fresh, symbol: "a.ts/run" },
      fresh,
      { ...chunk, symbol: "without-embedding" },
    ],
  );

  assert.deepEqual(result, { written: 2, stale: [stale, removed] });
  assert.notEqual(readPublication(db), publication);
  const nextPublication = readPublication(db);

  assert.deepEqual(
    writeChunkVectors(
      db,
      "app",
      [],
    ),
    { written: 0, stale: [] },
  );

  assert.equal(readPublication(db), nextPublication);
});
