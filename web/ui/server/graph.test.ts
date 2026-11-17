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
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import { seedFacts } from "./test/facts.ts";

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

    const facts: Fact[] = [];

    const span = db.prepare(
      "INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES ('a', '000.js', ?, ?, ?)",
    );

    for (let index = 0; index < 7; index += 1) {
      const symbol = `fn${index}`;
      const line = index * 10 + 1;
      facts.push({ role: "decl", name: symbol, symbol, line });

      span.run(
        symbol,
        line,
        line + 5,
      );

      if (index < 6) {
        facts.push({
          role: "call",
          name: `fn${index + 1}`,
          symbol: `call${index}`,
          line: line + 1,
          origin: { file: "000.js", symbol: `fn${index + 1}` },
        });
      }
    }

    seedFacts(
      db,
      "a",
      { "000.js": { facts } },
    );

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
      INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES
        ('a', 'a.js', 'outer', 1, 12),
        ('a', 'a.js', 'inner', 4, 7);
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text) VALUES
        ('a', 'a.js', 'outer', 1, 0, 10, 'function outer() {}');
      INSERT INTO export (repo, file, name, decl_file, line) VALUES
        ('a', 'a.js', 'outer', 'a.js', 1);
    `);

    const facts: Record<string, { facts: Fact[] }> = {
      "a.js": {
        facts: [
          { role: "decl", name: "outer", symbol: "outer", line: 1 },
          { role: "decl", name: "inner", symbol: "inner", line: 4 },
          {
            role: "call",
            name: "inner",
            symbol: "c1",
            line: 2,
            origin: { file: "a.js", symbol: "inner" },
          },
          {
            role: "call",
            name: "outer",
            symbol: "c2",
            line: 5,
            origin: { file: "a.js", symbol: "outer" },
          },
          {
            role: "call",
            name: "outer",
            symbol: "c3",
            line: 9,
            origin: { file: "a.js", symbol: "outer" },
          },
          { role: "call", name: "unresolved", symbol: "c4", line: 10 },
          {
            role: "call",
            name: "empty",
            symbol: "c5",
            line: 11,
            origin: { file: "a.js", symbol: "" },
          },
        ],
      },
      "b.js": {
        facts: [
          { role: "decl", name: "testOnly", symbol: "testOnly", line: 1 },
          { role: "decl", name: "unused", symbol: "unused", line: 2 },
          {
            role: "call",
            name: "outer",
            symbol: "c6",
            line: 3,
            origin: { file: "a.js", symbol: "outer" },
          },
          {
            role: "ref",
            name: "outer",
            symbol: "r1",
            line: 4,
            origin: { file: "a.js", symbol: "outer" },
          },
          {
            role: "call",
            name: "empty",
            symbol: "c7",
            line: 5,
            origin: { file: "a.js", symbol: "" },
          },
          {
            role: "call",
            name: "outer",
            symbol: "c10",
            line: 6,
            origin: { file: "a.js", symbol: "outer", repo: "other" },
          },
        ],
      },
      "test.js": {
        facts: [
          {
            role: "call",
            name: "outer",
            symbol: "c8",
            line: 1,
            origin: { file: "a.js", symbol: "outer" },
          },
          {
            role: "call",
            name: "testOnly",
            symbol: "c9",
            line: 2,
            origin: { file: "b.js", symbol: "testOnly" },
          },
        ],
      },
    };

    const chunk = db.prepare(`
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
      VALUES ('a', 'b.js', ?, ?, 0, 1000, ?)
    `);

    for (let index = 0; index < 100; index += 1) {
      facts["b.js"]!.facts.push({
        role: "decl",
        name: "unrelated",
        symbol: `unrelated${index}`,
        line: index + 10,
      });

      chunk.run(
        `unrelated${index}`,
        index + 10,
        "x".repeat(1000),
      );
    }

    seedFacts(
      db,
      "a",
      facts,
    );

    // Сохраняем legacy-случай: пустой символ цели при отсутствующем файле.
    db.exec(
      "UPDATE fact_data SET origin_file_id = NULL WHERE repo = 'a' AND line = 11 AND role = 'call'",
    );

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
