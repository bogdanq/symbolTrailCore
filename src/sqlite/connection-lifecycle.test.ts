/** Публичное открытие читателя освобождает handle при ошибке настройки. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Database from "better-sqlite3";
import {
  openIndex,
  openIndexRead,
  readRepo,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";

it("сбрасывает общий кэш файловой базы после записи через другое соединение", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-cache-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.sqlite");
  const writer = openIndex(file);
  const reader = openIndexRead(file);
  t.after(() => writer.close());
  t.after(() => reader.close());
  const maps = storageFixture();

  writeRepo(
    writer,
    "app",
    maps,
    { root: "/app", at: "before", configuration: {} },
  );

  const snapshot = readRepo(reader, "app");
  assert.ok(snapshot);
  assert.equal(readRepo(reader, "app"), snapshot);

  writeRepo(
    writer,
    "app",
    maps,
    { root: "/app", at: "after", configuration: {} },
  );

  assert.equal(readRepo(reader, "app")?.meta.at, "after");
});

it("изолирует кэш независимых баз в памяти", (t) => {
  const first = openIndex(":memory:");
  const second = openIndex(":memory:");
  t.after(() => first.close());
  t.after(() => second.close());

  writeRepo(
    first,
    "app",
    storageFixture(),
    { root: "/first", at: "now", configuration: {} },
  );

  assert.ok(readRepo(first, "app"));
  assert.equal(readRepo(second, "app"), undefined);
});

it("закрывает соединение читателя, если настройка PRAGMA завершилась ошибкой", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-reader-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.sqlite");
  openIndex(file).close();
  const failure = new Error("reader pragma failed");
  let opened: IndexDb | undefined;

  t.mock.method(
    Database.prototype,
    "pragma",
    function (this: IndexDb) {
      opened = this;

      throw failure;
    },
  );

  try {
    assert.throws(
      () => openIndexRead(file),
      (error) => error === failure,
    );

    assert.ok(opened);
    assert.equal(opened.open, false);
  }

  finally {
    if (opened?.open) opened.close();
  }
});
