import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import type { IndexDb } from "../../../src/sqlite/open.ts";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { readDeclHead } from "./chain.ts";
import { readFileRow } from "./files.ts";
import { readRepoRow } from "./repos.ts";
import { SliceNotFound } from "./sql-util.ts";

describe("point rows", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "details-"));
    db = new Database(path.join(dir, "index.sqlite"));
    sqliteVec.load(db);
    applySchema(db);
    db.pragma("foreign_keys = ON");
    seed(db);
  });

  after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns one repo without the other repo row", () => {
    const row = readRepoRow(db, "alpha");

    assert.equal(row.name, "alpha");
    assert.equal(row.files, 2);
    assert.equal(row.bytes, 30);
    assert.deepEqual(row.out, [{ to: "beta", kind: "import", n: 1 }]);
  });

  it("returns the asked file without edge lists", () => {
    const file = readFileRow(
      db,
      "alpha",
      "b.js",
    );

    assert.equal(file.id, "b.js");
    assert.equal(file.repo, "alpha");
    assert.equal(file.absPath, "/alpha/b.js");
    assert.equal(file.size, 20);
    assert.equal(file.tag, "test");
    assert.equal(Object.hasOwn(file, "out"), false);
    assert.equal(Object.hasOwn(file, "in"), false);
    assert.equal(Object.hasOwn(file, "exports"), false);
  });

  it("returns the earliest decl and ignores a call with the same symbol", () => {
    const decl = readDeclHead(
      db,
      "alpha",
      "a.js",
      "foo",
    );

    assert.equal(decl.role, "decl");
    assert.equal(decl.file, "a.js");
    assert.equal(decl.symbol, "foo");
    assert.equal(decl.line, 4);
    assert.equal(decl.name, "second");
    assert.equal(decl.signature, "second()");
  });

  it("throws SliceNotFound when the repo, file, or decl is missing", () => {
    assert.throws(() => readRepoRow(db, "missing"), SliceNotFound);

    assert.throws(
      () =>
        readFileRow(
          db,
          "alpha",
          "missing.js",
        ),
      SliceNotFound,
    );

    assert.throws(
      () =>
        readDeclHead(
          db,
          "alpha",
          "a.js",
          "missing",
        ),
      SliceNotFound,
    );
  });
});

function seed(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('alpha', '/alpha', '2020-01-01T00:00:00.000Z'),
      ('beta', '/beta', '2020-01-02T00:00:00.000Z');
    INSERT INTO file (repo, id, abs_path, tag, size) VALUES
      ('alpha', 'a.js', '/alpha/a.js', NULL, 10),
      ('alpha', 'b.js', '/alpha/b.js', 'test', 20),
      ('beta', 'c.js', '/beta/c.js', NULL, 30);
    INSERT INTO file_edge (repo, from_file, to_file, kind, line, to_repo) VALUES
      ('alpha', 'a.js', 'c.js', 'import', 1, 'beta'),
      ('beta', 'c.js', 'a.js', 'import', 2, 'alpha');
  `);

  const insertFact = db.prepare(
    `INSERT INTO fact (repo, file, line, role, name, symbol)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const insertDecl = db.prepare(
    `INSERT INTO decl (fact_id, signature, span_start, span_end)
     VALUES (?, ?, ?, ?)`,
  );

  const late = insertFact.run(
    "alpha",
    "a.js",
    9,
    "decl",
    "late",
    "foo",
  );

  insertFact.run(
    "alpha",
    "a.js",
    1,
    "call",
    "called",
    "foo",
  );

  const second = insertFact.run(
    "alpha",
    "a.js",
    4,
    "decl",
    "second",
    "foo",
  );

  const first = insertFact.run(
    "alpha",
    "a.js",
    4,
    "decl",
    "first",
    "foo",
  );

  insertDecl.run(
    idOf(late.lastInsertRowid),
    "late()",
    1,
    2,
  );

  insertDecl.run(
    idOf(second.lastInsertRowid),
    "second()",
    3,
    4,
  );

  insertDecl.run(
    idOf(first.lastInsertRowid),
    "first()",
    5,
    6,
  );
}

function idOf(value: number | bigint): number {
  if (typeof value === "bigint") {
    return Number(value);
  }

  return value;
}
