import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { parsePageQuery } from "./page.ts";
import { readWorldCounts, readWorldSummary } from "./world-summary.ts";

it("aggregates files and complete SCCs before paging repos, including cross-repo and test cycles", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(`INSERT INTO repo (name, root, at) VALUES ('a', '/a', ''), ('b', '/b', ''), ('c', '/c', '');
      INSERT INTO file (repo, id, abs_path, tag, size) VALUES
        ('a', 'a.js', '/a/a.js', NULL, 1), ('a', 'b.js', '/a/b.js', NULL, 1),
        ('a', 'test.js', '/a/test.js', 'test', 1), ('b', 'a.js', '/b/a.js', NULL, 1),
        ('c', 'a.js', '/c/a.js', NULL, 1);
      INSERT INTO file_edge (repo, from_file, to_file, kind, to_repo) VALUES
        ('a', 'a.js', 'b.js', 'import', NULL), ('a', 'b.js', 'a.js', 'import', NULL),
        ('a', 'test.js', 'test.js', 'import', NULL),
        ('b', 'a.js', 'a.js', 'import', 'c'), ('c', 'a.js', 'a.js', 'import', 'b');`);

    const query = parsePageQuery(new URLSearchParams({ pageSize: "1" }));

    assert.deepEqual(
      readWorldSummary(
        db,
        "files",
        false,
      ),
      { total: 5, repositories: 3, inside: 0, cross: 0 },
    );

    assert.equal(
      readWorldSummary(
        db,
        "files",
        true,
      ).total,
      4,
    );

    const files = readWorldCounts(
      db,
      "files",
      false,
      query,
    );

    assert.equal(files.total, 3);
    assert.deepEqual(files.items, [{ repo: "a", count: 3 }]);

    assert.deepEqual(
      readWorldCounts(
        db,
        "files",
        true,
        { ...query, page: 1 },
      ).items,
      [{ repo: "b", count: 1 }],
    );

    assert.deepEqual(
      readWorldSummary(
        db,
        "cycles",
        false,
      ),
      { total: 2, repositories: 1, inside: 2, cross: 1 },
    );

    assert.deepEqual(
      readWorldSummary(
        db,
        "cycles",
        true,
      ),
      { total: 1, repositories: 1, inside: 1, cross: 1 },
    );

    assert.deepEqual(
      readWorldCounts(
        db,
        "cycles",
        false,
        query,
      ).items,
      [{ repo: "a", count: 2 }],
    );

    assert.deepEqual(
      readWorldCounts(
        db,
        "cycles",
        false,
        { ...query, page: 1 },
      ).items,
      [],
    );
  }

  finally {
    db.close();
  }
});
