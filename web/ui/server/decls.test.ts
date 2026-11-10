import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import type { IndexDb } from "../../../src/sqlite/open.ts";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { readDeclPage } from "./chain.ts";
import { parsePageQuery } from "./page.ts";

describe("decl page", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "decls-"));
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

  it("keeps the smaller file of one symbol and pages the next", () => {
    const calls = db
      .prepare<[string, string], { n: number | bigint }>(
        "SELECT COUNT(*) AS n FROM fact WHERE role = ? AND symbol = ?",
      )
      .get("call", "foo");

    const decls = db
      .prepare<[string, string], { n: number | bigint }>(
        "SELECT COUNT(*) AS n FROM fact WHERE role = ? AND symbol = ?",
      )
      .get("decl", "foo");

    assert.ok(calls);
    assert.equal(Number(calls.n), 1);
    assert.ok(decls);
    assert.equal(Number(decls.n), 2);

    const first = readDeclPage(db, queryOf({ pageSize: "1" }));

    assert.equal(first.total, 1);
    assert.equal(first.page, 0);
    assert.equal(first.pageSize, 1);
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0]?.role, "decl");
    assert.equal(first.items[0]?.file, "a.js");
    assert.equal(first.items[0]?.line, 9);
    assert.equal(first.items[0]?.symbol, "foo");
    assert.equal(first.items[0]?.name, "kept");
    assert.equal(first.items[0]?.originFile, null);
    assert.equal(first.items[0]?.lineStart, null);

    db.exec(`
      INSERT INTO file (repo, id, abs_path) VALUES
        ('alpha', 'z.js', '/alpha/z.js');
      INSERT INTO fact (repo, file, line, role, name, symbol) VALUES
        ('alpha', 'z.js', 3, 'decl', 'other', 'aaa');
    `);

    const page = readDeclPage(
      db,
      queryOf({ page: "0", pageSize: "1", sort: "file", dir: "asc" }),
    );

    assert.equal(page.total, 2);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.symbol, "foo");
    assert.equal(page.items[0]?.file, "a.js");

    const next = readDeclPage(
      db,
      queryOf({ page: "1", pageSize: "1", sort: "file", dir: "asc" }),
    );

    assert.equal(next.total, 2);
    assert.equal(next.items.length, 1);
    assert.equal(next.items[0]?.symbol, "aaa");
    assert.equal(next.items[0]?.file, "z.js");
  });
});

function queryOf(raw: Record<string, string>) {
  return parsePageQuery(new URLSearchParams(raw));
}

function seed(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('alpha', '/alpha', '2020-01-01T00:00:00.000Z');
    INSERT INTO file (repo, id, abs_path) VALUES
      ('alpha', 'a.js', '/alpha/a.js'),
      ('alpha', 'b.js', '/alpha/b.js');
    INSERT INTO fact (repo, file, line, role, name, symbol) VALUES
      ('alpha', 'b.js', 1, 'decl', 'early', 'foo'),
      ('alpha', 'a.js', 9, 'decl', 'kept', 'foo'),
      ('alpha', 'a.js', 1, 'call', 'called', 'foo');
  `);
}
