import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import type { IndexDb } from "../../../src/sqlite/open.ts";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { catalogCounts, catalogPage } from "./catalog.ts";
import type { PageQuery } from "./page.ts";

function pageQuery(patch: Partial<PageQuery>): PageQuery {
  return {
    page: 0,
    pageSize: 50,
    sort: null,
    dir: "asc",
    cursor: null,
    ...patch,
  };
}

describe("catalogPage", () => {
  it("inspects only the middle name after sort", () => {
    const seen: string[] = [];
    const page = catalogPage(
      ["c", "a", "b"],
      pageQuery({ page: 1, pageSize: 1 }),
      (name) => {
        seen.push(name);

        return name;
      },
    );

    assert.deepEqual(seen, ["b"]);
    assert.deepEqual(page.items, ["b"]);
  });

  it("reverses name order before the slice", () => {
    const seen: string[] = [];
    const page = catalogPage(
      ["c", "a", "b"],
      pageQuery({ page: 0, pageSize: 2, sort: "name", dir: "desc" }),
      (name) => {
        seen.push(name);

        return name;
      },
    );

    assert.deepEqual(seen, ["c", "b"]);
    assert.deepEqual(page.items, ["c", "b"]);
  });

  it("keeps total as the full name count", () => {
    const page = catalogPage(
      ["c", "a", "b"],
      pageQuery({ page: 1, pageSize: 1 }),
      (name) => name,
    );

    assert.equal(page.total, 3);
    assert.equal(page.items.length, 1);
  });

  it("keeps name ascending when sort is unknown", () => {
    const seen: string[] = [];
    const page = catalogPage(
      ["c", "a", "b"],
      pageQuery({ page: 0, pageSize: 1, sort: "bytes", dir: "desc" }),
      (name) => {
        seen.push(name);

        return name;
      },
    );

    assert.deepEqual(seen, ["a"]);
    assert.deepEqual(page.items, ["a"]);
  });
});

describe("catalogCounts", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "catalog-counts-"));
    db = new Database(path.join(dir, "index.sqlite"));
    sqliteVec.load(db);
    applySchema(db);
    db.pragma("foreign_keys = ON");
    seedCounts(db);
  });

  after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns two repos and three files", () => {
    const counts = catalogCounts(db);

    assert.equal(counts.repoCount, 2);
    assert.equal(counts.fileCount, 3);
  });
});

function seedCounts(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('a', '/a', '2020-01-01T00:00:00.000Z'),
      ('b', '/b', '2020-01-02T00:00:00.000Z');
    INSERT INTO file (repo, id, abs_path) VALUES
      ('a', 'a.js', '/a/a.js'),
      ('a', 'b.js', '/a/b.js'),
      ('b', 'c.js', '/b/c.js');
  `);
}
