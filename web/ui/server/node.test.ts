import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { readNode, readNodeAt, NodeRequestError } from "./node.ts";
import { SliceNotFound } from "./sql-util.ts";

it("resolves a usage to its innermost declaration within its repo and file", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(`
      INSERT INTO repo (name, root, at) VALUES ('app', '/app', ''), ('other', '/other', '');
      INSERT INTO file (repo, id, abs_path) VALUES
        ('app', 'caller.ts', '/app/caller.ts'),
        ('other', 'caller.ts', '/other/caller.ts');
      INSERT INTO fact (repo, file, line, role, name, symbol, decl_kind) VALUES
        ('app', 'caller.ts', 1, 'decl', 'outer', 'outer', 'function'),
        ('app', 'caller.ts', 1, 'decl', 'param', 'param', 'parameter'),
        ('app', 'caller.ts', 4, 'decl', 'inner', 'inner', 'function'),
        ('app', 'caller.ts', 30, 'decl', 'single', 'single', 'variable'),
        ('other', 'caller.ts', 1, 'decl', 'remote', 'remote', 'function');
      INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES
        ('app', 'caller.ts', 'outer', 1, 20),
        ('app', 'caller.ts', 'param', 1, 1),
        ('app', 'caller.ts', 'inner', 4, 8),
        ('other', 'caller.ts', 'remote', 1, 20);
    `);

    for (const [repo, line, symbol] of [
      ["app", 1, "outer"],
      ["app", 3, "outer"],
      ["app", 5, "inner"],
      ["app", 8, "inner"],
      ["app", 9, "outer"],
      ["app", 30, "single"],
      ["other", 5, "remote"],
    ] as const) {
      assert.deepEqual(
        readNodeAt(
          db,
          repo,
          "caller.ts",
          line,
        ),
        readNode(
          db,
          repo,
          symbol,
        ),
      );
    }

    assert.equal(
      readNodeAt(
        db,
        "app",
        "caller.ts",
        25,
      ).decl,
      null,
    );

    db.exec(`
      INSERT INTO file (repo, id, abs_path) VALUES ('app', 'aaa.ts', '/app/aaa.ts');
      INSERT INTO fact (repo, file, line, role, name, symbol, decl_kind)
      VALUES ('app', 'aaa.ts', 1, 'decl', 'anotherOuter', 'outer', 'function');
    `);

    assert.equal(
      readNodeAt(
        db,
        "app",
        "caller.ts",
        3,
      ).decl?.file,
      "caller.ts",
    );

    assert.equal(
      readNodeAt(
        db,
        "app",
        "caller.ts",
        3,
      ).decl?.name,
      "outer",
    );

    assert.throws(
      () =>
        readNodeAt(
          db,
          "app",
          "missing.ts",
          1,
        ),
      SliceNotFound,
    );

    for (const line of [0, -1, 1.5, NaN, Infinity]) {
      assert.throws(
        () =>
          readNodeAt(
            db,
            "app",
            "caller.ts",
            line,
          ),
        NodeRequestError,
      );
    }
  }

  finally {
    db.close();
  }
});
