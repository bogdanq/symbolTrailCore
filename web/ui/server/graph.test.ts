import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { readGraph } from "./test/graph.ts";
import { readNode } from "./node.ts";
import { readChain } from "./chain.ts";
import {
  externalFanInByFile,
  symbolFanIn,
  symbolFanOut,
  prodCallMissing,
} from "../src/shared/utils/metrics.ts";
import {
  testCallCount,
  callerFileCount,
} from "../src/pages/symbol/utils/view.ts";

it("returns all graph nodes and edges independently of table pages", () => {
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec("INSERT INTO repo (name, root, at) VALUES ('a', '/a', '')");

    const file = db.prepare(
      "INSERT INTO file (repo, id, abs_path, size) VALUES ('a', ?, ?, 1)",
    );

    const edge = db.prepare(
      "INSERT INTO file_edge (repo, from_file, to_file, kind) VALUES ('a', ?, ?, 'import')",
    );

    for (let index = 0; index < 230; index += 1) {
      const id = `${String(index).padStart(3, "0")}.js`;
      file.run(id, `/a/${id}`);

      if (index > 0) edge.run("000.js", id);
    }

    edge.run("229.js", "000.js");
    const query = new URLSearchParams({ kind: "world-files" });
    const first = readGraph(db, query);
    assert.equal(first.nodes.length, 230);
    assert.equal(first.totalNodes, 230);
    assert.equal(first.totalEdges, 230);
    assert.equal(first.edges.length, 230);
    assert.equal(new Set(first.nodes.map((node) => node.id)).size, 230);

    const fileGraph = readGraph(
      db,
      new URLSearchParams({
        kind: "file",
        repo: "a",
        file: "000.js",
      }),
    );

    assert.equal(fileGraph.nodes.length, 230);
    assert.equal(fileGraph.edges.length, 230);

    const cycles = readGraph(db, new URLSearchParams({ kind: "world-cycles" }));
    assert.equal(cycles.cycles, 1);
    assert.equal(cycles.totalNodes, 2);
    assert.equal(cycles.nodes.length, 2);

    assert.equal(
      readNode(
        db,
        "a",
        "229.js",
      ).file?.id,
      "229.js",
    );

    assert.deepEqual(
      readNode(
        db,
        "a",
        "dir/src",
      ).directory,
      { repo: "a", path: "src" },
    );

    for (let index = 1; index < 229; index += 1) {
      edge.run(
        `${String(index).padStart(3, "0")}.js`,
        `${String(index + 1).padStart(3, "0")}.js`,
      );
    }

    const largeCycle = readGraph(
      db,
      new URLSearchParams({ kind: "world-cycles" }),
    );

    assert.equal(largeCycle.cycles, 1);
    assert.equal(largeCycle.totalNodes, 230);
    assert.equal(largeCycle.nodes.length, 230);
    assert.equal(largeCycle.edges.length, largeCycle.totalEdges);

    db.exec(`INSERT INTO repo (name, root, at) VALUES ('ui', '/ui', '');
      INSERT INTO file (repo, id, abs_path, size) VALUES ('ui', 'src/index.js', '/ui/src/index.js', 1);
      INSERT INTO file_edge (repo, from_file, to_repo, to_file, kind) VALUES ('a', '229.js', 'ui', 'src/index.js', 'import');`);

    assert.deepEqual(
      readNode(
        db,
        "a",
        "dir/ui/src",
      ).directory,
      { repo: "ui", path: "src" },
    );

    const decl = db.prepare(
      "INSERT INTO fact (repo, file, line, role, name, symbol) VALUES ('a', '000.js', ?, 'decl', ?, ?)",
    );

    const span = db.prepare(
      "INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES ('a', '000.js', ?, ?, ?)",
    );

    const call = db.prepare(
      "INSERT INTO fact (repo, file, line, role, name, symbol, origin_file, origin_symbol) VALUES ('a', '000.js', ?, 'call', ?, ?, '000.js', ?)",
    );

    for (let index = 0; index < 7; index += 1) {
      const symbol = `fn${index}`;
      const line = index * 10 + 1;

      decl.run(
        line,
        symbol,
        symbol,
      );

      span.run(
        symbol,
        line,
        line + 5,
      );

      if (index < 6)
        call.run(
          line + 1,
          `fn${index + 1}`,
          `call${index}`,
          `fn${index + 1}`,
        );
    }

    const symbols = readGraph(
      db,
      new URLSearchParams({
        kind: "symbol",
        repo: "a",
        file: "000.js",
        symbol: "fn0",
      }),
    );

    assert.equal(symbols.totalNodes, 6);
    assert.equal(symbols.nodes.length, 6);
    assert.equal(Math.max(...symbols.nodes.map((node) => node.depth ?? 0)), 5);
  }

  finally {
    db.close();
  }
});

it("reads node metrics without loading unrelated declaration snippets", () => {
  const statements: string[] = [];

  const db = new Database(":memory:", {
    verbose: (sql) => statements.push(String(sql)),
  });

  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(`
      INSERT INTO repo (name, root, at) VALUES ('a', '/a', '');
      INSERT INTO file (repo, id, abs_path, tag) VALUES
        ('a', 'a.js', '/a/a.js', NULL),
        ('a', 'b.js', '/a/b.js', NULL),
        ('a', 'test.js', '/a/test.js', 'test');
      INSERT INTO fact (repo, file, line, role, name, symbol) VALUES
        ('a', 'a.js', 1, 'decl', 'outer', 'outer'),
        ('a', 'a.js', 4, 'decl', 'inner', 'inner'),
        ('a', 'b.js', 1, 'decl', 'testOnly', 'testOnly'),
        ('a', 'b.js', 2, 'decl', 'unused', 'unused');
      INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES
        ('a', 'a.js', 'outer', 1, 12),
        ('a', 'a.js', 'inner', 4, 7);
      INSERT INTO fact (repo, file, line, role, name, symbol, origin_file, origin_symbol, origin_repo) VALUES
        ('a', 'a.js', 2, 'call', 'inner', 'c1', 'a.js', 'inner', NULL),
        ('a', 'a.js', 5, 'call', 'outer', 'c2', 'a.js', 'outer', NULL),
        ('a', 'a.js', 9, 'call', 'outer', 'c3', 'a.js', 'outer', NULL),
        ('a', 'a.js', 10, 'call', 'unresolved', 'c4', NULL, NULL, NULL),
        ('a', 'a.js', 11, 'call', 'empty', 'c5', NULL, '', NULL),
        ('a', 'b.js', 3, 'call', 'outer', 'c6', 'a.js', 'outer', NULL),
        ('a', 'b.js', 4, 'ref', 'outer', 'r1', 'a.js', 'outer', NULL),
        ('a', 'b.js', 5, 'call', 'empty', 'c7', 'a.js', '', NULL),
        ('a', 'test.js', 1, 'call', 'outer', 'c8', 'a.js', 'outer', NULL),
        ('a', 'test.js', 2, 'call', 'testOnly', 'c9', 'b.js', 'testOnly', NULL),
        ('a', 'b.js', 6, 'call', 'outer', 'c10', 'a.js', 'outer', 'other');
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text) VALUES
        ('a', 'a.js', 'outer', 1, 0, 10, 'function outer() {}');
      INSERT INTO export (repo, file, name, decl_file, line) VALUES
        ('a', 'a.js', 'outer', 'a.js', 1);
    `);

    const insert = db.prepare(`
      INSERT INTO fact (repo, file, line, role, name, symbol)
      VALUES ('a', 'b.js', ?, 'decl', 'unrelated', ?)
    `);

    const chunk = db.prepare(`
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
      VALUES ('a', 'b.js', ?, ?, 0, 1000, ?)
    `);

    for (let index = 0; index < 100; index += 1) {
      insert.run(index + 10, `unrelated${index}`);

      chunk.run(
        `unrelated${index}`,
        index + 10,
        "x".repeat(1000),
      );
    }

    const rows = readChain(db, "a");
    const tests = new Set(["test.js"]);
    statements.length = 0;

    const file = readNode(
      db,
      "a",
      "a.js",
    );

    assert.equal(file.fanIn, 3);
    assert.equal(file.fanIn, externalFanInByFile(rows).get("a.js") ?? 0);

    assert.equal(
      statements.some((sql) => /JOIN chunk/.test(sql)),
      false,
    );

    statements.length = 0;

    for (const symbol of ["outer", "inner", "testOnly", "unused"]) {
      const node = readNode(
        db,
        "a",
        symbol,
      );

      assert.equal(node.decl?.symbol, symbol);
      assert.equal(node.fanIn, symbolFanIn(rows, symbol));
      assert.equal(node.fanOut, symbolFanOut(rows, symbol));

      assert.equal(
        node.testCalls,
        testCallCount(
          rows,
          symbol,
          tests,
        ),
      );

      assert.equal(node.callers, callerFileCount(rows, symbol));

      assert.equal(
        node.dead,
        prodCallMissing(
          rows,
          symbol,
          tests,
        ),
      );
    }

    const snippetReads = statements.filter((sql) => /JOIN chunk/.test(sql));

    assert.equal(snippetReads.length, 4);
    assert.ok(snippetReads.every((sql) => /LIMIT 1/.test(sql)));

    assert.equal(
      readNode(
        db,
        "a",
        "outer",
      ).fanOut,
      2,
    );

    assert.deepEqual(
      readNode(
        db,
        "a",
        "door/a.js/outer",
      ),
      readNode(
        db,
        "a",
        "outer",
      ),
    );

    statements.length = 0;

    assert.equal(
      readNode(
        db,
        "a",
        "missing",
      ).decl,
      null,
    );

    assert.equal(
      statements.some((sql) => /JOIN chunk/.test(sql)),
      false,
    );
  }

  finally {
    db.close();
  }
});
