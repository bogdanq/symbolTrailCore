import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  writeRepo,
  type IndexDb,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { readNode, readNodeAt, NodeRequestError } from "./node.ts";
import { SliceNotFound } from "./sql-util.ts";
import { readRepoMap } from "./repo-map.ts";

function seed(
  db: IndexDb,
  repo: string,
  facts: Record<string, Fact[]>,
  tests: string[] = [],
): void {
  const maps: RepoMaps = {
    fileMap: Object.fromEntries(
      Object.keys(facts).map((id) => [
        id,
        {
          id,
          absPath: `/${repo}/${id}`,
          in: [],
          out: [],
          exports: {},
          ...(tests.includes(id) ? { tag: "test" as const } : {}),
        },
      ]),
    ),
    factsMap: Object.fromEntries(
      Object.entries(facts).map(([file, facts]) => [file, { facts }]),
    ),
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };

  writeRepo(
    db,
    repo,
    maps,
    { root: `/${repo}`, at: "test", configuration: {} },
  );
}

it("reads directory targets without decoding unrelated facts", () => {
  const db = openIndex(":memory:");

  try {
    seed(
      db,
      "app",
      {
        "src/feature/main.ts": [
          { role: "decl", name: "main", symbol: "main", line: 1 },
        ],
        "src/shared/helper.ts": [],
        "unrelated.ts": Array.from({ length: 800 }, (_, line) => ({
          role: "call",
          name: "other",
          symbol: `unused-${line}`,
          line: line + 1,
          origin: { file: "unrelated.ts", symbol: "other" },
        })),
      },
    );

    seed(
      db,
      "ui",
      { "packages/helper.ts": [], "entry.ts": [] },
    );

    db.exec(`
      INSERT INTO file_edge (repo, from_file, to_file, to_repo, kind) VALUES
        ('app', 'src/feature/main.ts', 'src/shared/helper.ts', NULL, 'import'),
        ('app', 'src/feature/main.ts', 'packages/helper.ts', 'ui', 'import'),
        ('app', 'src/feature/main.ts', 'entry.ts', 'ui', 'import');
    `);

    const definition = db
      .prepare<[], { sql: string }>(
        "SELECT sql FROM sqlite_master WHERE type = 'view' AND name = 'fact'",
      )
      .get();

    assert.ok(definition);
    let decoded = 0;

    db.function(
      "decoded",
      { varargs: true },
      () => {
        decoded += 1;

        return 1;
      },
    );

    db.exec(`DROP VIEW fact; ${definition.sql} WHERE decoded()`);

    db.exec(`CREATE TEMP VIEW fact_data AS
      SELECT * FROM main.fact_data WHERE decoded(id)`);

    for (const [prefix, id, repo, target] of [
      ["src/feature", "dir/src/shared", "app", "src/shared"],
      ["src/feature", "dir/ui/packages", "ui", "packages"],
      ["src/feature", "dir/ui/entry.ts", "ui", "entry.ts"],
      ["src/feature", "dir/missing", "app", "missing"],
      ["src/feature-sibling", "dir/ui/packages", "app", "ui/packages"],
      ["", "dir/ui/packages", "ui", "packages"],
    ]) {
      decoded = 0;

      const detail = readNode(
        db,
        "app",
        id,
        prefix,
      );

      assert.deepEqual(detail.directory, { repo, path: target });
      assert.equal(detail.file, null);
      assert.equal(detail.decl, null);
      assert.ok(decoded < 20, `декодировано фактов: ${decoded}`);
    }
  }

  finally {
    db.close();
  }
});

it("preserves directory collisions, export doors and edge order", () => {
  const db = openIndex(":memory:");

  try {
    seed(
      db,
      "app",
      {
        "ui/packages/a.ts": [{ role: "decl", name: "a", symbol: "a", line: 1 }],
        "outside.ts": [
          {
            role: "call",
            name: "a",
            symbol: "call",
            line: 1,
            origin: { file: "ui/packages/a.ts", symbol: "" },
          },
        ],
      },
    );

    seed(
      db,
      "ui",
      { "packages/remote.ts": [] },
    );

    db.exec(`INSERT INTO file_edge (repo, from_file, to_file, to_repo, kind)
      VALUES ('app', 'ui/packages/a.ts', 'packages/remote.ts', 'ui', 'import')`);

    for (const exported of [false, true]) {
      if (exported) {
        db.exec(`INSERT INTO export (repo, file, name, decl_file, line)
          VALUES ('app', 'ui/packages/a.ts', 'a', 'ui/packages/a.ts', 1)`);
      }

      for (const prefix of ["", "ui", "ui/packages", "missing"]) {
        const expected = readRepoMap(
          db,
          "app",
          prefix,
          false,
        );

        for (const [id, directory] of expected.directories ?? []) {
          assert.deepEqual(
            readNode(
              db,
              "app",
              id.slice("app:".length),
              prefix,
            ).directory,
            directory,
          );
        }
      }
    }
  }

  finally {
    db.close();
  }
});

it("reads symbol metrics without decoding unrelated facts", () => {
  const db = openIndex(":memory:");

  try {
    seed(
      db,
      "app",
      {
        "target.ts": [
          { role: "decl", name: "outer", symbol: "outer", line: 1 },
          { role: "decl", name: "inner", symbol: "inner", line: 4 },
          {
            role: "call",
            name: "outer",
            symbol: "recursive",
            line: 2,
            origin: { file: "target.ts", symbol: "outer" },
          },
          {
            role: "call",
            name: "callee",
            symbol: "nested",
            line: 5,
            origin: { file: "target.ts", symbol: "callee" },
          },
          {
            role: "call",
            name: "callee",
            symbol: "outgoing",
            line: 9,
            origin: { file: "target.ts", symbol: "callee" },
          },
        ],
        "caller.ts": [
          {
            role: "call",
            name: "outer",
            symbol: "prod",
            line: 1,
            origin: { file: "target.ts", symbol: "outer" },
          },
        ],
        "test.ts": [
          {
            role: "call",
            name: "outer",
            symbol: "test",
            line: 1,
            origin: { file: "target.ts", symbol: "outer" },
          },
        ],
        "unrelated.ts": Array.from({ length: 800 }, (_, line) => ({
          role: "call",
          name: "other",
          symbol: `unused-${line}`,
          line: line + 1,
          origin: { file: "unrelated.ts", symbol: "other" },
        })),
      },
      ["test.ts"],
    );

    db.exec(`
      INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES
        ('app', 'target.ts', 'outer', 1, 10),
        ('app', 'target.ts', 'inner', 4, 6);
    `);

    const definition = db
      .prepare<[], { sql: string }>(
        "SELECT sql FROM sqlite_master WHERE type = 'view' AND name = 'fact'",
      )
      .get();

    assert.ok(definition);
    let decoded = 0;

    db.function("decoded", () => {
      decoded += 1;

      return 1;
    });

    db.exec(`DROP VIEW fact; ${definition.sql} WHERE decoded()`);

    const detail = readNode(
      db,
      "app",
      "outer",
    );

    assert.equal(detail.decl?.symbol, "outer");
    assert.equal(detail.fanIn, 3);
    assert.equal(detail.fanOut, 2);
    assert.equal(detail.testCalls, 1);
    assert.equal(detail.callers, 3);
    assert.equal(detail.dead, false);
    assert.ok(decoded < 30, `декодировано фактов: ${decoded}`);
  }

  finally {
    db.close();
  }
});

it("resolves a usage to its innermost declaration within its repo and file", () => {
  const db = openIndex(":memory:");

  try {
    seed(
      db,
      "app",
      {
        "caller.ts": [
          {
            role: "decl",
            name: "outer",
            symbol: "outer",
            line: 1,
            declKind: "function",
          },
          {
            role: "decl",
            name: "param",
            symbol: "param",
            line: 1,
            declKind: "parameter",
          },
          {
            role: "decl",
            name: "inner",
            symbol: "inner",
            line: 4,
            declKind: "function",
          },
          {
            role: "decl",
            name: "single",
            symbol: "single",
            line: 30,
            declKind: "variable",
          },
        ],
      },
    );

    seed(
      db,
      "other",
      {
        "caller.ts": [
          {
            role: "decl",
            name: "remote",
            symbol: "remote",
            line: 1,
            declKind: "function",
          },
        ],
      },
    );

    db.exec(`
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
      INSERT INTO fact_file (repo, file) VALUES ('app', 'aaa.ts');
      INSERT INTO fact_data (repo, file_id, line, role, name, symbol_id, decl_kind)
      SELECT 'app', ff.id, 1, 'decl', 'anotherOuter', s.id, 'function'
      FROM fact_file ff, fact_string s
      WHERE ff.repo = 'app' AND ff.file = 'aaa.ts' AND s.value = 'outer';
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
