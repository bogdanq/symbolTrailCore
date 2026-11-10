import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { parsePageQuery } from "./page.ts";
import { readCommits, readCommitIssues } from "./symbol-commits.ts";

it("pages unique commits before issues, isolates repos and continues large issue lists", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(`INSERT INTO repo (name, root, at) VALUES ('a', '/a', ''), ('b', '/b', '');
      INSERT INTO "commit" (repo, sha, author, at, message) VALUES
        ('a', 'first', 'A', '2026-01-02', 'first'),
        ('a', 'second', 'A', '2026-01-02', 'second'),
        ('a', 'third', 'A', '2026-01-01', 'third'),
        ('b', 'first', 'B', '2026-01-03', 'other');
      INSERT INTO sha_point (repo, sha, file, symbol) VALUES
        ('a', 'first', 'a.js', 'foo'), ('a', 'first', 'b.js', 'foo'),
        ('a', 'second', 'a.js', 'foo'), ('a', 'third', 'a.js', 'foo'),
        ('b', 'first', 'a.js', 'foo');
      INSERT INTO commit_issue (repo, sha, issue_id) VALUES
        ('a', 'first', 'I-1'), ('a', 'first', 'I-2'),
        ('a', 'first', 'I-3'), ('a', 'first', 'I-4'),
        ('a', 'first', 'I-5'), ('a', 'second', 'J-1'), ('b', 'first', 'OTHER');`);

    const first = readCommits(
      db,
      "a",
      "a.js",
      "foo",
      parsePageQuery(new URLSearchParams({ pageSize: "2" })),
    );

    assert.equal(first.total, 3);

    assert.deepEqual(
      first.items.map((item) => item.sha),
      ["first", "second"],
    );

    assert.deepEqual(first.items[0]?.issues, ["I-1", "I-2"]);
    assert.equal(first.items[0]?.nextCursor, "I-2");
    assert.deepEqual(first.items[1]?.issues, ["J-1"]);
    assert.equal(first.items[1]?.nextCursor, null);

    const issues = readCommitIssues(
      db,
      "a",
      "first",
      parsePageQuery(new URLSearchParams({ pageSize: "2", cursor: "I-2" })),
    );

    assert.deepEqual(issues, { items: ["I-3", "I-4"], nextCursor: "I-4" });

    assert.deepEqual(
      readCommitIssues(
        db,
        "a",
        "first",
        parsePageQuery(new URLSearchParams({ pageSize: "2", cursor: "I-4" })),
      ),
      { items: ["I-5"], nextCursor: null },
    );

    const second = readCommits(
      db,
      "a",
      "a.js",
      "foo",
      parsePageQuery(new URLSearchParams({ pageSize: "2", page: "1" })),
    );

    assert.deepEqual(
      second.items.map((item) => item.sha),
      ["third"],
    );

    assert.equal(
      readCommits(
        db,
        "a",
        "a.js",
        "missing",
        parsePageQuery(new URLSearchParams()),
      ).total,
      0,
    );
  }

  finally {
    db.close();
  }
});
