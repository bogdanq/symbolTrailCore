import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  openIndexRead,
  writeRepo,
  type IndexDb,
} from "../../../src/sqlite/store.ts";
import { readDeclPage } from "./chain.ts";
import { parsePageQuery } from "./page.ts";

describe("decl page", () => {
  let db: IndexDb;
  let dir = "";

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), "decls-"));
    db = openIndex(path.join(dir, "index.sqlite"));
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

    seed(db, true);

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

  it("reads the total and declarations from one snapshot during a publication", () => {
    const reader = openIndexRead(db.name);
    let published = false;

    try {
      reader.function("publish_decl_change", () => {
        if (!published) {
          db.exec(`UPDATE fact_data SET name = 'published'
            WHERE role = 'decl' AND name = 'kept'`);

          published = true;
        }

        return 1;
      });

      reader.exec(`CREATE TEMP VIEW fact_data AS
        SELECT * FROM main.fact_data WHERE publish_decl_change()`);

      const query = queryOf({});
      const filters = { hideTest: false, name: "kept" };

      const page = readDeclPage(
        reader,
        query,
        filters,
      );

      assert.equal(published, true);
      assert.equal(page.total, 1);

      assert.deepEqual(
        page.items.map((row) => row.name),
        ["kept"],
      );

      const next = readDeclPage(
        reader,
        query,
        filters,
      );

      assert.equal(next.total, 0);
      assert.deepEqual(next.items, []);
    }

    finally {
      reader.close();
    }
  });
});

describe("decl page projection", () => {
  let db: IndexDb;
  const reads: string[] = [];
  const decoded: number[] = [];

  before(() => {
    db = openIndex(":memory:");

    seedFacts(
      db,
      "alpha",
      {
        "a.js": [
          { line: 9, role: "decl", name: "kept", symbol: "foo" },
          { line: 9, role: "decl", name: "tie", symbol: "foo" },
          { line: 10, role: "decl", name: "later", symbol: "foo" },
          { line: 1, role: "call", name: "called", symbol: "foo" },
        ],
        "b.js": [
          { line: 1, role: "decl", name: "early", symbol: "foo" },
          { line: 3, role: "decl", name: "other", symbol: "bar" },
        ],
      },
    );

    seedFacts(
      db,
      "beta",
      {
        "a.js": [{ line: 2, role: "decl", name: "beta", symbol: "foo" }],
      },
    );

    db.exec(`
      UPDATE decl SET signature = (SELECT name || '()' FROM fact WHERE id = fact_id),
        span_start = (SELECT line FROM fact WHERE id = fact_id),
        span_end = (SELECT line + 10 FROM fact WHERE id = fact_id);
      INSERT INTO decl_line (repo, symbol, file, line_start, line_end) VALUES
        ('alpha', 'foo', 'a.js', 9, 19),
        ('beta', 'foo', 'a.js', 2, 12);
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
        VALUES
        ('alpha', 'a.js', 'foo', 9, 0, 10, 'kept source'),
        ('alpha', 'b.js', 'foo', 1, 0, 10, 'discarded source'),
        ('beta', 'a.js', 'foo', 2, 0, 10, 'beta source');
    `);

    db.function("read_snippet", (value: unknown) => {
      assert.equal(typeof value, "string");
      reads.push(String(value));

      return value;
    });

    db.exec(`
      CREATE TEMP VIEW chunk AS
      SELECT repo, file, symbol, read_snippet(text) AS text FROM main.chunk;
    `);

    db.function("decode_fact", (id: number) => {
      decoded.push(id);

      return 1;
    });

    db.exec(`CREATE TEMP VIEW fact AS
      SELECT * FROM main.fact WHERE decode_fact(id)`);
  });

  after(() => db.close());

  it("reads snippets only for the selected page unless sorting by snippet", () => {
    const sorts = [
      "symbol",
      "line",
      "name",
      "file",
      "kind",
      "signature",
      "repo",
      "lineStart",
      "lineEnd",
      "spanStart",
      "spanEnd",
      "parent",
    ];

    for (const sort of sorts) {
      for (const dir of ["asc", "desc"]) {
        reads.length = 0;
        decoded.length = 0;

        const page = readDeclPage(
          db,
          queryOf({ page: "1", pageSize: "1", sort, dir }),
        );

        assert.equal(page.total, 3);
        assert.equal(page.items.length, 1);
        assert.ok(reads.length <= 1, `${sort} ${dir}: ${reads.length} reads`);

        assert.ok(
          decoded.length <= 1,
          `${sort} ${dir}: ${decoded.length} facts`,
        );
      }
    }
  });

  it("keeps repo, file, line and id precedence before sorting by snippet", () => {
    reads.length = 0;

    const page = readDeclPage(db, queryOf({ sort: "snippet", dir: "asc" }));

    assert.equal(page.total, 3);

    assert.deepEqual(
      page.items.map((row) => [row.repo, row.symbol, row.name, row.snippet]),
      [
        ["alpha", "bar", "other", undefined],
        ["beta", "foo", "beta", "beta source"],
        ["alpha", "foo", "kept", "kept source"],
      ],
    );

    assert.ok(!reads.includes("discarded source"));
    assert.equal(page.items[2]?.signature, "kept()");
    assert.equal(page.items[2]?.lineStart, 9);
    assert.equal(page.items[2]?.span_end, 19);

    const outside = readDeclPage(
      db,
      queryOf({ page: String(Number.MAX_SAFE_INTEGER) }),
    );

    assert.equal(outside.total, 3);
    assert.deepEqual(outside.items, []);
  });

  it("keeps id precedence across repos when paging symbols in both directions", () => {
    const alpha = ["alpha", "foo", "kept"];
    const beta = ["beta", "foo", "beta"];
    const other = ["alpha", "bar", "other"];

    for (const dir of ["asc", "desc"]) {
      const expected =
        dir === "asc" ? [other, alpha, beta] : [alpha, beta, other];

      for (const [page, row] of expected.entries()) {
        const result = readDeclPage(
          db,
          queryOf({ page: String(page), pageSize: "1", sort: "symbol", dir }),
        );

        assert.deepEqual(
          result.items.map((item) => [item.repo, item.symbol, item.name]),
          [row],
        );
      }
    }

    assert.deepEqual(
      readDeclPage(db, queryOf({ sort: "unknown" })),
      readDeclPage(db, queryOf({ sort: "symbol" })),
    );
  });

  it("returns an empty page for an empty index", () => {
    const empty = openIndex(":memory:");

    try {
      assert.deepEqual(readDeclPage(empty, queryOf({})), {
        items: [],
        total: 0,
        page: 0,
        pageSize: 50,
      });
    }

    finally {
      empty.close();
    }
  });
});

function queryOf(raw: Record<string, string>) {
  return parsePageQuery(new URLSearchParams(raw));
}

function seed(db: IndexDb, includeOther = false): void {
  const files: Record<string, Fact[]> = {
    "b.js": [{ line: 1, role: "decl", name: "early", symbol: "foo" }],
    "a.js": [
      { line: 9, role: "decl", name: "kept", symbol: "foo" },
      { line: 1, role: "call", name: "called", symbol: "foo" },
    ],
  };

  if (includeOther) {
    files["z.js"] = [{ line: 3, role: "decl", name: "other", symbol: "aaa" }];
  }

  seedFacts(
    db,
    "alpha",
    files,
  );
}

function seedFacts(
  db: IndexDb,
  repo: string,
  files: Record<string, Fact[]>,
): void {
  writeRepo(
    db,
    repo,
    {
      fileMap: Object.fromEntries(
        Object.keys(files).map((id) => [
          id,
          { id, absPath: `/${repo}/${id}`, out: [], in: [], exports: {} },
        ]),
      ),
      factsMap: Object.fromEntries(
        Object.entries(files).map(([id, facts]) => [id, { facts }]),
      ),
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    },
    { root: `/${repo}`, at: "2020-01-01T00:00:00.000Z" },
  );
}
