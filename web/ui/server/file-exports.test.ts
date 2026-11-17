import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { before, after, describe, it } from "node:test";
import { openIndex, type IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { FileExport, ExportRef } from "../src/api/exports/types.ts";
import { slicesMiddleware } from "./slices.ts";
import { repoRoot } from "./sql-util.ts";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import { seedFacts } from "./test/facts.ts";

describe("export pages HTTP → SQLite → JSON", () => {
  let dir = "";
  let origin = "";
  let server: Server;
  let db: IndexDb;

  before(async () => {
    const databases = path.join(repoRoot, ".SymbolTrail/db");
    mkdirSync(databases, { recursive: true });
    dir = mkdtempSync(path.join(databases, "test-file-exports-"));
    db = openIndex(path.join(dir, "index.sqlite"));
    seed(db);

    server = createServer((req, res) =>
      slicesMiddleware(
        req,
        res,
        () => res.writeHead(404).end(),
      ),
    );

    await new Promise<void>((resolve) =>
      server.listen(
        0,
        "127.0.0.1",
        resolve,
      ),
    );

    const address = server.address();
    assert.ok(address && typeof address === "object");
    origin = `http://127.0.0.1:${address.port}/api/w/${path.basename(dir)}`;
  });

  after(async () => {
    server?.closeAllConnections();

    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()));

    db?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function request(kind: string, extra: Record<string, string> = {}) {
    return fetch(
      `${origin}/${kind}?${new URLSearchParams({ repo: "app", file: "showcase.js", ...extra })}`,
    );
  }

  async function page<T>(
    kind: string,
    extra: Record<string, string> = {},
  ): Promise<Page<T>> {
    const response = await request(kind, extra);
    assert.equal(response.status, 200);

    return (await response.json()) as Page<T>;
  }

  it("pages export names independently with total and exact declaration addresses", async () => {
    const first = await page<FileExport>("file-exports");
    const last = await page<FileExport>("file-exports", { page: "1" });
    assert.equal(first.total, 69);
    assert.equal(first.items.length, 50);
    assert.equal(last.items.length, 19);

    assert.deepEqual(first.items[0], {
      name: "alias",
      file: "decl.js",
      line: 10,
    });

    const all = [...first.items, ...last.items];
    assert.equal(new Set(all.map((item) => item.name)).size, first.total);

    assert.deepEqual(
      all.map((item) => item.name),
      all.map((item) => item.name).sort(),
    );

    assert.equal(
      (await page<FileExport>("file-exports", { pageSize: "1000" })).pageSize,
      100,
    );

    assert.deepEqual(
      (
        await page<FileExport>("file-exports", {
          page: String(Number.MAX_SAFE_INTEGER),
        })
      ).items,
      [],
    );

    assert.deepEqual(
      await page<FileExport>("file-exports", { file: "empty.js" }),
      { items: [], total: 0, page: 0, pageSize: 50 },
    );

    assert.equal(
      (await page<FileExport>("file-exports", { repo: "other" })).total,
      1,
    );
  });

  it("pages exact fact and barrel references after deduplication", async () => {
    const calls: ExportRef[] = Array.from({ length: 121 }, (_, index) => ({
      repo: "app",
      file: "caller.js",
      line: index + 1,
      role: "call",
    }));

    const facts: ExportRef[] = [
      ...calls,
      { repo: "app", file: "caller.js", line: 10, role: "read" },
      { repo: "app", file: "caller.js", line: 10, role: "type" },
      { repo: "app", file: "caller.js", line: 10, role: "write" },
      { repo: "other", file: "caller.js", line: 1, role: "call" },
    ];

    const wildcardImports: ExportRef[] = [
      { repo: "app", file: "empty-import.js", line: 40, role: "import" },
      { repo: "app", file: "star.js", line: 30, role: "import" },
    ];

    const expectedByName: Record<string, ExportRef[]> = {
      foo: [
        ...facts,
        ...wildcardImports,
        { repo: "app", file: "cycle-user.js", line: 50, role: "import" },
        { repo: "app", file: "detached-user.js", line: 60, role: "import" },
        { repo: "app", file: "direct.js", line: 21, role: "import" },
        { repo: "other", file: "direct.js", line: 20, role: "import" },
      ],
      alias: [...facts, ...wildcardImports],
      fallback: [...wildcardImports],
      ghost: [{ repo: "app", file: "ghost-user.js", line: 80, role: "import" }],
    };

    for (const [name, expected] of Object.entries(expectedByName)) {
      expected.sort(
        (a, b) =>
          a.repo.localeCompare(b.repo) ||
          a.file.localeCompare(b.file) ||
          a.line - b.line ||
          a.role.localeCompare(b.role),
      );

      const collected: ExportRef[] = [];

      const first = await page<ExportRef>("export-refs", {
        name,
        pageSize: "7",
      });

      assert.equal(
        first.total,
        expected.length,
        name,
      );

      for (
        let index = 0;
        index < Math.max(1, Math.ceil(first.total / 7));
        index += 1
      ) {
        const result =
          index === 0
            ? first
            : await page<ExportRef>("export-refs", {
                name,
                pageSize: "7",
                page: String(index),
              });

        assert.ok(result.items.length <= 7);
        assert.equal(result.total, expected.length);
        collected.push(...result.items);
      }

      assert.deepEqual(
        collected,
        expected,
        name,
      );
    }

    const foo = await page<ExportRef>("export-refs", {
      name: "foo",
      pageSize: "100",
    });

    assert.ok(foo.total > 100);
    assert.equal(foo.items.length, 100);

    const tail = await page<ExportRef>("export-refs", {
      name: "foo",
      pageSize: "100",
      page: "1",
    });

    assert.ok(
      [...foo.items, ...tail.items].some((item) => item.repo === "other"),
    );

    assert.deepEqual(
      await page<ExportRef>("export-refs", { name: "foo", pageSize: "100" }),
      foo,
    );
  });

  it("keeps usage roles, duplicate-free places, named lines and imports through cyclic and detached barrels", async () => {
    const all: ExportRef[] = [];

    const first = await page<ExportRef>("export-refs", {
      name: "foo",
      pageSize: "100",
    });

    const last = await page<ExportRef>("export-refs", {
      name: "foo",
      pageSize: "100",
      page: "1",
    });

    all.push(...first.items, ...last.items);
    assert.equal(all.length, first.total);

    assert.equal(
      new Set(all.map((item) => JSON.stringify(item))).size,
      all.length,
    );

    for (const role of ["call", "read", "write", "type", "import"]) {
      assert.ok(all.some((item) => item.role === role));
    }

    for (const [file, line] of [
      ["direct.js", 21],
      ["star.js", 30],
      ["empty-import.js", 40],
      ["cycle-user.js", 50],
      ["detached-user.js", 60],
    ] as const) {
      assert.ok(
        all.some(
          (item) =>
            item.file === file && item.line === line && item.role === "import",
        ),
        file,
      );
    }

    assert.ok(!all.some((item) => item.line === 998 || item.line === 999));
    assert.ok(!all.some((item) => item.file === "wrong-star.js"));

    const past = await page<ExportRef>("export-refs", {
      name: "foo",
      page: String(Number.MAX_SAFE_INTEGER),
    });

    assert.equal(past.total, first.total);
    assert.deepEqual(past.items, []);

    assert.equal(
      (await page<ExportRef>("export-refs", { name: "foo", pageSize: "1000" }))
        .pageSize,
      100,
    );

    assert.equal(
      (await page<ExportRef>("export-refs", { name: "foo" })).items.length,
      50,
    );

    assert.deepEqual(await page<ExportRef>("export-refs", { name: "name00" }), {
      items: [],
      total: 0,
      page: 0,
      pageSize: 50,
    });
  });

  it("returns 404 for missing file or export instead of an empty success", async () => {
    for (const kind of ["file-exports", "export-refs"]) {
      assert.equal(
        (await request(kind, { file: "missing.js", name: "foo" })).status,
        404,
      );

      assert.equal(
        (await request(kind, { repo: "missing", name: "foo" })).status,
        404,
      );
    }

    assert.equal(
      (await request("export-refs", { name: "missing" })).status,
      404,
    );
  });

  it("falls back to the named declaration when the showcase line is not a declaration", async () => {
    const expected: ExportRef[] = [
      { repo: "app", file: "caller.js", line: 998, role: "call" },
      { repo: "app", file: "cycle-user.js", line: 50, role: "import" },
      { repo: "app", file: "detached-user.js", line: 60, role: "import" },
      { repo: "app", file: "direct.js", line: 21, role: "import" },
      { repo: "app", file: "empty-import.js", line: 40, role: "import" },
      { repo: "app", file: "star.js", line: 30, role: "import" },
      { repo: "other", file: "direct.js", line: 20, role: "import" },
    ];

    const result = await page<ExportRef>("export-refs", {
      file: "detached.js",
      name: "foo",
      pageSize: "100",
    });

    assert.deepEqual(result.items, expected);
    assert.equal(result.total, expected.length);
    assert.ok(result.items.some((item) => item.line === 998));

    assert.ok(
      !result.items.some(
        (item) =>
          item.role === "call" && item.line === 1 && item.repo === "app",
      ),
    );
  });
});

function seed(db: IndexDb) {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES ('app','/app',''),('other','/other','');
  `);

  const file = db.prepare(
    "INSERT INTO file (repo, id, abs_path) VALUES (?, ?, ?)",
  );

  for (const repo of ["app", "other"]) {
    for (const id of [
      "showcase.js",
      "decl.js",
      "empty.js",
      "caller.js",
      "direct.js",
      "star.js",
      "empty-import.js",
      "barrel.js",
      "cycle.js",
      "cycle-user.js",
      "detached.js",
      "detached-user.js",
      "wrong.js",
      "wrong-star.js",
      "ghost-user.js",
    ]) {
      file.run(
        repo,
        id,
        `/${repo}/${id}`,
      );
    }
  }

  const showcase = db.prepare(
    "INSERT INTO export (repo, file, name, decl_file, line) VALUES (?, ?, ?, ?, ?)",
  );

  for (const [name, line] of [
    ["foo", 10],
    ["alias", 10],
    ["fallback", 99],
  ] as const) {
    showcase.run(
      "app",
      "showcase.js",
      name,
      "decl.js",
      line,
    );
  }

  showcase.run(
    "app",
    "showcase.js",
    "ghost",
    "ghost.js",
    1,
  );

  for (let index = 0; index < 65; index += 1) {
    showcase.run(
      "app",
      "showcase.js",
      `name${String(index).padStart(2, "0")}`,
      "empty.js",
      index + 1,
    );
  }

  for (const id of ["decl.js", "barrel.js", "cycle.js", "detached.js"]) {
    showcase.run(
      "app",
      id,
      "foo",
      "decl.js",
      10,
    );
  }

  showcase.run(
    "app",
    "wrong.js",
    "foo",
    "empty.js",
    1,
  );

  showcase.run(
    "other",
    "showcase.js",
    "foo",
    "decl.js",
    10,
  );

  db.exec(
    "UPDATE export SET line = 99 WHERE repo = 'app' AND file = 'detached.js' AND name = 'foo'",
  );

  const declarations: Fact[] = [
    {
      role: "decl",
      name: "foo",
      symbol: "early",
      line: 2,
      declKind: "function",
    },
    {
      role: "decl",
      name: "foo",
      symbol: "foo",
      line: 10,
      declKind: "function",
    },
    {
      role: "decl",
      name: "foo",
      symbol: "param",
      line: 10,
      declKind: "parameter",
    },
  ];

  const calls: Fact[] = Array.from({ length: 121 }, (_, index) => ({
    role: "call",
    name: "foo",
    symbol: `call${index + 1}`,
    line: index + 1,
    origin: { file: "decl.js", symbol: "foo" },
  }));

  calls.push({
    role: "call",
    name: "foo",
    symbol: "duplicate",
    line: 1,
    origin: { file: "decl.js", symbol: "foo" },
  });

  for (const [role, access] of [
    ["ref", "read"],
    ["ref", "write"],
    ["type", undefined],
  ] as const) {
    calls.push({
      role,
      access,
      name: "foo",
      symbol: `${role}${access ?? "null"}`,
      line: 10,
      origin: { file: "decl.js", symbol: "foo" },
    });
  }

  calls.push(
    {
      role: "call",
      name: "foo",
      symbol: "wrongDecl",
      line: 998,
      origin: { file: "decl.js", symbol: "early" },
    },
    {
      role: "call",
      name: "foo",
      symbol: "wrongParam",
      line: 999,
      origin: { file: "decl.js", symbol: "param" },
    },
  );

  seedFacts(
    db,
    "app",
    {
      "decl.js": { facts: declarations },
      "caller.js": { facts: calls },
    },
  );

  seedFacts(
    db,
    "other",
    {
      "caller.js": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "far",
            line: 1,
            origin: { file: "decl.js", symbol: "foo", repo: "app" },
          },
          {
            role: "call",
            name: "foo",
            symbol: "otherHome",
            line: 999,
            origin: { file: "decl.js", symbol: "foo" },
          },
        ],
      },
    },
  );

  const edge = db.prepare(
    "INSERT INTO file_edge (repo, from_file, to_file, kind, line, to_repo) VALUES (?, ?, ?, ?, ?, ?)",
  );

  const spec = db.prepare(
    "INSERT INTO edge_specifier (edge_id, ord, name, line) VALUES (?, ?, ?, ?)",
  );

  function connect(
    from: string,
    to: string,
    kind: string,
    line: number,
    names: string[],
    fromRepo = "app",
    toRepo: string | null = null,
  ) {
    const id = edge.run(
      fromRepo,
      from,
      to,
      kind,
      line,
      toRepo,
    ).lastInsertRowid;

    names.forEach((name, ord) =>
      spec.run(
        id,
        ord,
        name,
        from === "direct.js" ? 20 + ord : null,
      ),
    );
  }

  connect(
    "barrel.js",
    "decl.js",
    "reexport",
    1,
    ["foo"],
  );

  connect(
    "cycle.js",
    "barrel.js",
    "reexport",
    2,
    ["*"],
  );

  connect(
    "barrel.js",
    "cycle.js",
    "reexport",
    3,
    ["foo"],
  );

  connect(
    "direct.js",
    "decl.js",
    "import",
    4,
    ["foo", "foo"],
  );

  connect(
    "star.js",
    "decl.js",
    "import",
    30,
    ["*"],
  );

  connect(
    "empty-import.js",
    "decl.js",
    "import",
    40,
    [],
  );

  connect(
    "cycle-user.js",
    "cycle.js",
    "import",
    50,
    ["foo"],
  );

  connect(
    "detached-user.js",
    "detached.js",
    "import",
    60,
    ["foo"],
  );

  connect(
    "wrong-star.js",
    "wrong.js",
    "import",
    70,
    ["*", "foo"],
  );

  connect(
    "ghost-user.js",
    "showcase.js",
    "import",
    80,
    ["ghost"],
  );

  connect(
    "decl.js",
    "decl.js",
    "import",
    90,
    ["foo"],
  );

  connect(
    "direct.js",
    "decl.js",
    "import",
    100,
    ["foo"],
    "other",
    "app",
  );
}
