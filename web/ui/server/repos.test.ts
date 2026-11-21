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
import { readRepoTable, readRepos } from "./repos.ts";

describe("repo table page", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "repos-"));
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

  it("returns every repo when the caller does not ask for a page", () => {
    const rows = readRepos(db);

    assert.equal(rows.length, 2);

    assert.deepEqual(
      rows.map((row) => row.name),
      ["a", "b"],
    );
  });

  it("returns only repo a on the first name page", () => {
    const page = readRepoTable(db, query("name", "asc"));

    assert.equal(page.total, 2);
    assert.equal(page.page, 0);
    assert.equal(page.pageSize, 1);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.name, "a");
    assert.equal(page.items[0]?.fanIn, 0);
  });

  it("returns repo b with fanIn 2 when sorted by fanIn desc", () => {
    const page = readRepoTable(db, query("fanIn", "desc"));

    assert.equal(page.total, 2);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.name, "b");
    assert.equal(page.items[0]?.fanIn, 2);
  });
});

function query(sort: string, dir: "asc" | "desc"): PageQuery {
  return {
    page: 0,
    pageSize: 1,
    sort,
    dir,
    cursor: null,
  };
}

function seed(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('a', '/a', '2020-01-01T00:00:00.000Z'),
      ('b', '/b', '2020-01-02T00:00:00.000Z');
    INSERT INTO file (repo, id, abs_path) VALUES
      ('a', 'a.js', '/a/a.js'),
      ('b', 'b.js', '/b/b.js');
    INSERT INTO file_edge (repo, from_file, to_file, kind, to_repo) VALUES
      ('a', 'a.js', 'b.js', 'import', 'b'),
      ('a', 'a.js', 'b.js', 'reexport', 'b');
  `);
}
