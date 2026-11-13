import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import type { IndexDb } from "../../../src/sqlite/open.ts";
import { applySchema } from "../../../src/sqlite/schema.ts";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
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
    const opened = openDb(["prod.js", "test.js"], {
      "prod.js": {
        facts: [
          { line: 1, role: "decl", name: "foo", symbol: "foo" },
          {
            line: 3,
            role: "call",
            name: "bar",
            symbol: "prod.js//bar",
            origin: { file: "test.js", symbol: "" },
          },
        ],
      },
      "test.js": {
        facts: [
          { line: 1, role: "decl", name: "bar", symbol: "bar" },
          {
            line: 2,
            role: "call",
            name: "foo",
            symbol: "test.js//foo",
            origin: { file: "prod.js", symbol: "foo" },
          },
          { line: 3, role: "call", name: "bar", symbol: "test.js//bar" },
        ],
      },
    });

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
    const opened = openDb(["prod.js", "test.js", "other.js", "src/a.js"], {
      "prod.js": {
        facts: [{ line: 1, role: "decl", name: "foo", symbol: "foo" }],
      },
      "test.js": {
        facts: [
          { line: 1, role: "decl", name: "bar", symbol: "bar" },
          {
            line: 2,
            role: "call",
            name: "foo",
            symbol: "test.js//foo",
            origin: { file: "prod.js", symbol: "foo" },
          },
        ],
      },
      "other.js": {
        facts: [{ line: 1, role: "decl", name: "other", symbol: "other" }],
      },
    });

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

it("preserves all counter sorts and incoming edges across pages and repos", () => {
  const opened = openDb(["src/a.js", "src/b.js", "test.js", "outside.js"], {
    "src/a.js": {
      facts: [
        { line: 1, role: "decl", name: "a", symbol: "a" },
        { line: 2, role: "decl", name: "b", symbol: "b" },
      ],
    },
    "test.js": {
      facts: [
        { line: 1, role: "decl", name: "test", symbol: "test" },
        {
          line: 2,
          role: "call",
          name: "a",
          symbol: "test-call",
          origin: { file: "src/a.js", symbol: "a" },
        },
      ],
    },
    "outside.js": {
      facts: [
        {
          line: 1,
          role: "call",
          name: "b",
          symbol: "prod-call",
          origin: { file: "src/a.js", symbol: "b" },
        },
      ],
    },
  });

  try {
    opened.db.exec(`
      INSERT INTO repo (name, root, at) VALUES ('other', '/other', '');
      INSERT INTO file (repo, id, abs_path) VALUES
        ('other', 'caller.js', '/other/caller.js');
      INSERT INTO file_edge (repo, from_file, to_file, to_repo, kind) VALUES
        ('r', 'src/b.js', 'src/a.js', NULL, 'import'),
        ('other', 'caller.js', 'src/a.js', 'r', 'import'),
        ('r', 'test.js', 'src/a.js', 'r', 'import'),
        ('r', 'src/a.js', 'caller.js', 'other', 'import');
    `);

    const expected = [
      {
        repo: "r",
        id: "outside.js",
        inCount: 0,
        outCount: 0,
        prod: 0,
        test: 0,
      },
      { repo: "r", id: "src/a.js", inCount: 3, outCount: 1, prod: 1, test: 0 },
      { repo: "r", id: "src/b.js", inCount: 0, outCount: 1, prod: 0, test: 0 },
      {
        repo: "r",
        id: "test.js",
        tag: "test",
        inCount: 0,
        outCount: 1,
        prod: 0,
        test: 1,
      },
    ];

    for (const sort of [
      "path",
      "tag",
      "in",
      "out",
      "prod",
      "test",
      "unknown",
    ]) {
      for (const dir of ["asc", "desc"] as const) {
        const value = (row: (typeof expected)[number]) => {
          if (sort === "tag") return row.tag === "test" ? 1 : 0;

          if (sort === "in") return row.inCount;

          if (sort === "out") return row.outCount;

          if (sort === "prod") return row.prod;

          if (sort === "test") return row.test;

          return row.id;
        };

        const sorted = [...expected].sort((left, right) => {
          const a = value(left);
          const b = value(right);
          const order = a < b ? -1 : a > b ? 1 : 0;

          return (
            order * (dir === "asc" ? 1 : -1) || left.id.localeCompare(right.id)
          );
        });

        for (let page = 0; page <= expected.length; page += 1) {
          const actual = readFileTable(
            opened.db,
            deadQuery(
              page,
              sort,
              dir,
            ),
            false,
            "r",
          );

          assert.equal(actual.total, expected.length);
          assert.deepEqual(actual.items, sorted.slice(page, page + 1));
        }
      }
    }
  }

  finally {
    opened.close();
  }
});

function wideQuery(sort: string): PageQuery {
  return {
    page: 0,
    pageSize: 10,
    sort,
    dir: "asc",
    cursor: null,
  };
}

function openDb(
  files: string[],
  factsMap: RepoMaps["factsMap"],
): { db: IndexDb; close: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "files-"));
  const db = openIndex(path.join(dir, "index.sqlite"));

  writeRepo(
    db,
    "r",
    {
      fileMap: Object.fromEntries(
        files.map((id) => [
          id,
          {
            id,
            absPath: `/r/${id}`,
            in: [],
            out: [],
            exports: {},
            ...(id === "test.js" ? { tag: "test" as const } : {}),
          },
        ]),
      ),
      factsMap,
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    },
    { root: "/r", at: "test", configuration: {} },
  );

  return {
    db,
    close() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
