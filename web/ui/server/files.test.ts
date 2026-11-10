import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import type { IndexDb } from "../../../src/sqlite/open.ts";
import { applySchema } from "../../../src/sqlite/schema.ts";
import type { PageQuery } from "./page.ts";
import { readFiles, readFileTable } from "./files.ts";

describe("file table page", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "files-"));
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

  it("keeps edges on the full file slice", () => {
    const files = readFiles(db);

    const source = files.find((file) => file.id === "a.js");

    assert.equal(files.length, 3);
    assert.equal(source?.out.length, 1);
    assert.equal(source?.out[0]?.to, "b.js");
  });

  it("returns a.js with outCount 1 on the first path page", () => {
    const page = readFileTable(
      db,
      query(0),
      false,
    );

    assert.equal(page.total, 3);
    assert.equal(page.page, 0);
    assert.equal(page.pageSize, 1);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.id, "a.js");
    assert.equal(page.items[0]?.repo, "r");
    assert.equal(page.items[0]?.tag, undefined);
    assert.equal(page.items[0]?.outCount, 1);
    assert.equal(page.items[0]?.inCount, 0);
    assert.equal(page.items[0]?.prod, 0);
    assert.equal(page.items[0]?.test, 0);
  });

  it("counts incoming edges for b.js when a.js is on another page", () => {
    const page = readFileTable(
      db,
      query(1),
      false,
    );

    assert.equal(page.total, 3);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.id, "b.js");
    assert.equal(page.items[0]?.inCount, 1);

    assert.equal(
      page.items.some((row) => row.id === "a.js"),
      false,
    );
  });

  it("excludes test files when test=0", () => {
    const first = readFileTable(
      db,
      query(0),
      true,
    );

    const second = readFileTable(
      db,
      query(1),
      true,
    );

    assert.equal(first.total, 2);
    assert.equal(second.total, 2);
    assert.equal(first.items[0]?.id, "a.js");
    assert.equal(second.items[0]?.id, "b.js");

    assert.equal(
      first.items.some((row) => row.id === "t.js"),
      false,
    );

    assert.equal(
      second.items.some((row) => row.id === "t.js"),
      false,
    );
  });
});

function query(page: number): PageQuery {
  return {
    page,
    pageSize: 1,
    sort: "path",
    dir: "asc",
    cursor: null,
  };
}

function seed(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('r', '/r', '2020-01-01T00:00:00.000Z');
    INSERT INTO file (repo, id, abs_path, tag) VALUES
      ('r', 'a.js', '/r/a.js', NULL),
      ('r', 'b.js', '/r/b.js', NULL),
      ('r', 't.js', '/r/t.js', 'test');
    INSERT INTO file_edge (repo, from_file, to_file, kind) VALUES
      ('r', 'a.js', 'b.js', 'import');
  `);
}

describe("file table dead counts", () => {
  let db: IndexDb;

  let close = (): void => {};

  before(() => {
    const opened = openDb(`
      INSERT INTO repo (name, root, at) VALUES
        ('r', '/r', '2020-01-01T00:00:00.000Z');
      INSERT INTO file (repo, id, abs_path, tag) VALUES
        ('r', 'prod.js', '/r/prod.js', NULL),
        ('r', 'test.js', '/r/test.js', 'test');
      INSERT INTO fact (
        repo, file, line, role, name, symbol, origin_symbol
      ) VALUES
        ('r', 'prod.js', 1, 'decl', 'foo', 'foo', NULL),
        ('r', 'test.js', 1, 'decl', 'bar', 'bar', NULL),
        ('r', 'test.js', 2, 'call', 'foo', 'test.js//foo', 'foo'),
        ('r', 'prod.js', 3, 'call', 'bar', 'prod.js//bar', ''),
        ('r', 'test.js', 3, 'call', 'bar', 'test.js//bar', NULL);
    `);

    db = opened.db;
    close = opened.close;
  });

  after(() => {
    close();
  });

  it("counts dead prod and test for the whole repo before limit", () => {
    const first = readFileTable(
      db,
      deadQuery(
        0,
        "prod",
        "desc",
      ),
      false,
      "r",
      "",
    );

    const second = readFileTable(
      db,
      deadQuery(
        1,
        "prod",
        "desc",
      ),
      false,
      "r",
      "",
    );

    assert.equal(first.total, 2);
    assert.equal(first.page, 0);
    assert.equal(first.pageSize, 1);
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0]?.id, "prod.js");
    assert.equal(first.items[0]?.prod, 1);
    assert.equal(first.items[0]?.test, 0);
    assert.equal(second.total, 2);
    assert.equal(second.items.length, 1);
    assert.equal(second.items[0]?.id, "test.js");
    assert.equal(second.items[0]?.prod, 0);
    assert.equal(second.items[0]?.test, 1);
  });

  it("keeps a test-only call as dead prod when test files are hidden", () => {
    const page = readFileTable(
      db,
      wideQuery("path"),
      true,
      "r",
      "",
    );

    assert.equal(page.total, 1);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.id, "prod.js");
    assert.equal(page.items[0]?.prod, 1);
    assert.equal(page.items[0]?.test, 0);
  });

  it("reports zero dead counts when repo is absent", () => {
    const page = readFileTable(
      db,
      wideQuery("path"),
      false,
      null,
      "",
    );

    assert.equal(page.total, 2);

    for (const row of page.items) {
      assert.equal(row.prod, 0);
      assert.equal(row.test, 0);
    }
  });

  it("sorts an unknown column as path", () => {
    const page = readFileTable(
      db,
      deadQuery(
        0,
        "nope",
        "asc",
      ),
      false,
      "r",
      "",
    );

    assert.equal(page.items[0]?.id, "prod.js");
  });
});

describe("file table prefix", () => {
  let db: IndexDb;

  let close = (): void => {};

  before(() => {
    const opened = openDb(`
      INSERT INTO repo (name, root, at) VALUES
        ('r', '/r', '2020-01-01T00:00:00.000Z');
      INSERT INTO file (repo, id, abs_path, tag) VALUES
        ('r', 'prod.js', '/r/prod.js', NULL),
        ('r', 'test.js', '/r/test.js', 'test'),
        ('r', 'other.js', '/r/other.js', NULL),
        ('r', 'src/a.js', '/r/src/a.js', NULL);
      INSERT INTO fact (
        repo, file, line, role, name, symbol, origin_symbol
      ) VALUES
        ('r', 'prod.js', 1, 'decl', 'foo', 'foo', NULL),
        ('r', 'test.js', 1, 'decl', 'bar', 'bar', NULL),
        ('r', 'test.js', 2, 'call', 'foo', 'test.js//foo', 'foo'),
        ('r', 'other.js', 1, 'decl', 'other', 'other', NULL);
    `);

    db = opened.db;
    close = opened.close;
  });

  after(() => {
    close();
  });

  it("does not copy an excluded file's dead count into the prefix", () => {
    const open = readFileTable(
      db,
      wideQuery("path"),
      false,
      "r",
      "",
    );

    const prod = open.items.find((row) => row.id === "prod.js");

    const other = open.items.find((row) => row.id === "other.js");

    const page = readFileTable(
      db,
      wideQuery("path"),
      false,
      "r",
      "src",
    );

    assert.equal(open.total, 4);
    assert.equal(prod?.prod, 1);
    assert.equal(prod?.test, 0);
    assert.equal(other?.prod, 1);
    assert.equal(other?.test, 0);
    assert.equal(page.total, 1);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.id, "src/a.js");
    assert.equal(page.items[0]?.prod, 0);
    assert.equal(page.items[0]?.test, 0);
  });
});

function deadQuery(page: number, sort: string, dir: "asc" | "desc"): PageQuery {
  return {
    page,
    pageSize: 1,
    sort,
    dir,
    cursor: null,
  };
}

function wideQuery(sort: string): PageQuery {
  return {
    page: 0,
    pageSize: 10,
    sort,
    dir: "asc",
    cursor: null,
  };
}

function openDb(sql: string): { db: IndexDb; close: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "files-"));
  const db = new Database(path.join(dir, "index.sqlite"));
  sqliteVec.load(db);
  applySchema(db);
  db.pragma("foreign_keys = ON");
  db.exec(sql);

  return {
    db,
    close() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
