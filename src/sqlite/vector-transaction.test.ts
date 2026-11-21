/** Обновление векторов читает актуальные 64-битные ID после получения write-lock. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  hasVectorSearch,
  openIndex,
  readPublication,
  writeChunkVectors,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";

const LARGE_ID = BigInt("9007199254740993");

const EMBEDDING = Array.from({ length: 768 }, (_, index) =>
  Number(index === 0),
);

it("сохраняет точный 64-битный ID при добавлении чанка с вектором", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = storageFixture();

  const chunk = {
    file: "папка/модуль.ts",
    line: 1,
    span_start: 0,
    span_end: 4,
    text: "body",
  };

  maps.chunkMap.chunks = [chunk];

  writeRepo(
    db,
    "retained",
    maps,
    { root: "/app", at: "now", configuration: {} },
  );

  db.prepare("UPDATE chunk SET id = ?").run(LARGE_ID - BigInt(1));
  maps.chunkMap.chunks = [{ ...chunk, embedding: EMBEDDING }];

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "now", configuration: {} },
  );

  const table = hasVectorSearch(db) ? "chunk_vec" : "chunk_vec_pending";
  const rows = db.prepare(`SELECT chunk_id FROM ${table}`).safeIntegers().all();
  assert.deepEqual(rows, [{ chunk_id: LARGE_ID }]);
});

it("использует ID, изменённый другим соединением перед началом транзакции", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vector-lock-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.sqlite");
  const db = openIndex(file);
  const competitor = openIndex(file);
  t.after(() => db.close());
  t.after(() => competitor.close());
  const maps = storageFixture();

  maps.chunkMap.chunks = [
    {
      file: "папка/модуль.ts",
      line: 1,
      span_start: 0,
      span_end: 4,
      text: "body",
    },
  ];

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "now", configuration: {} },
  );

  const publication = readPublication(db);
  const exec = db.exec.bind(db);
  let replaced = false;

  t.mock.method(
    db,
    "exec",
    (sql: string): IndexDb => {
      if (sql === "BEGIN IMMEDIATE" && !replaced) {
        replaced = true;
        competitor.prepare("UPDATE chunk SET id = ?").run(LARGE_ID);
      }

      return exec(sql);
    },
  );

  writeChunkVectors(
    db,
    "app",
    [{ ...maps.chunkMap.chunks[0], embedding: EMBEDDING }],
  );

  assert.equal(replaced, true);
  assert.notEqual(readPublication(db), publication);

  const table = hasVectorSearch(db) ? "chunk_vec" : "chunk_vec_pending";
  const rows = db.prepare(`SELECT chunk_id FROM ${table}`).safeIntegers().all();
  assert.deepEqual(rows, [{ chunk_id: LARGE_ID }]);
  assert.equal(db.inTransaction, false);
});

it("откатывает уже записанные векторы при неверной размерности следующего", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = storageFixture();

  const chunk = {
    file: "папка/модуль.ts",
    line: 1,
    span_start: 0,
    span_end: 4,
    text: "body",
  };

  maps.chunkMap.chunks = [chunk];

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "now", configuration: {} },
  );

  const publication = readPublication(db);

  assert.throws(
    () =>
      writeChunkVectors(
        db,
        "app",
        [
          { ...chunk, embedding: EMBEDDING },
          { ...chunk, embedding: [1] },
        ],
      ),
    /768/,
  );

  assert.equal(readPublication(db), publication);
  assert.deepEqual(db.prepare("SELECT * FROM chunk_vec_pending").all(), []);

  if (hasVectorSearch(db)) {
    assert.deepEqual(db.prepare("SELECT chunk_id FROM chunk_vec").all(), []);
  }

  assert.equal(db.inTransaction, false);
});
