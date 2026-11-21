import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { before, after, describe, it } from "node:test";
import { openIndex, type IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { FileNameRow } from "../src/api/files/types.ts";
import { slicesMiddleware } from "./slices.ts";
import { repoRoot } from "./sql-util.ts";

describe("file body names HTTP → SQLite → JSON", () => {
  let dir = "";
  let origin = "";
  let server: Server;

  before(async () => {
    const databases = path.join(repoRoot, ".SymbolTrail/db");
    mkdirSync(databases, { recursive: true });
    dir = mkdtempSync(path.join(databases, "test-file-names-"));
    const db = openIndex(path.join(dir, "index.sqlite"));

    try {
      seed(db);
    }

    finally {
      db.close();
    }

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
    origin = `http://127.0.0.1:${address.port}/api/w/${path.basename(dir)}/file-names`;
  });

  after(async () => {
    server?.closeAllConnections();

    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()));

    rmSync(dir, { recursive: true, force: true });
  });

  function request(extra: Record<string, string> = {}) {
    return fetch(
      `${origin}?${new URLSearchParams({ repo: "app", file: "source.ts", ...extra })}`,
    );
  }

  async function page(
    extra: Record<string, string> = {},
  ): Promise<Page<FileNameRow>> {
    const response = await request(extra);
    assert.equal(response.status, 200);

    return (await response.json()) as Page<FileNameRow>;
  }

  it("deduplicates raw names per target before LIMIT and preserves first occurrence order", async () => {
    const first = await page();
    assert.equal(first.total, 109);
    assert.equal(first.items.length, 50);
    assert.equal(first.pageSize, 50);
    assert.equal(first.items[0]?.name, "*");
    assert.equal(first.items[0]?.kind, "reexport");
    assert.equal(first.items[0]?.targetFile, "lib/index.ts");
    assert.equal(first.items[1]?.ord, 6);

    const collected: FileNameRow[] = [];

    for (let index = 0; index < Math.ceil(first.total / 7); index += 1) {
      const result = await page({ page: String(index), pageSize: "7" });
      assert.equal(result.total, first.total);
      assert.ok(result.items.length <= 7);
      collected.push(...result.items);
    }

    assert.equal(collected.length, 109);

    assert.equal(
      new Set(
        collected.map((item) =>
          JSON.stringify([item.name, item.targetRepo, item.targetFile]),
        ),
      ).size,
      109,
    );

    assert.deepEqual(
      collected.map((item) => item.name),
      [
        "*",
        ...Array.from({ length: 105 }, (_, index) => `name${index}`),
        "same",
        "same",
        "*",
      ],
    );

    assert.deepEqual(
      collected.slice(-3).map((item) => item.targetRepo),
      ["app", "other", "other"],
    );

    assert.equal(collected[106]?.kind, "reexport");
    assert.deepEqual(await page(), first);
  });

  it("bounds pages including huge offsets and scopes identical paths by repository", async () => {
    assert.equal((await page({ pageSize: "1000" })).items.length, 100);
    assert.equal((await page({ pageSize: "1000" })).pageSize, 100);
    assert.equal((await page({ page: "2" })).items.length, 9);

    for (const number of ["99", String(Number.MAX_SAFE_INTEGER)]) {
      const past = await page({ page: number });
      assert.equal(past.total, 109);
      assert.deepEqual(past.items, []);
    }

    const other = await page({ repo: "other" });
    assert.equal(other.total, 1);
    assert.equal(other.items[0]?.name, "foreign");
  });

  it("distinguishes a valid empty file from a missing address", async () => {
    assert.deepEqual(await page({ file: "empty.ts" }), {
      items: [],
      total: 0,
      page: 0,
      pageSize: 50,
    });

    const missing: Record<string, string>[] = [
      { file: "missing.ts" },
      { repo: "missing" },
      { repo: "" },
    ];

    for (const extra of missing) {
      assert.equal((await request(extra)).status, 404);
    }
  });
});

function seed(db: IndexDb) {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES ('app','/app',''),('other','/other','');
    INSERT INTO file (repo, id, abs_path) VALUES
      ('app','source.ts','/app/source.ts'),('app','empty.ts','/app/empty.ts'),
      ('other','source.ts','/other/source.ts');
  `);

  const edge = db.prepare(
    "INSERT INTO file_edge (repo, from_file, to_file, kind, to_repo) VALUES (?, 'source.ts', 'lib/index.ts', ?, ?)",
  );

  const spec = db.prepare(
    "INSERT INTO edge_specifier (edge_id, ord, name) VALUES (?, ?, ?)",
  );

  const first = edge.run(
    "app",
    "reexport",
    null,
  ).lastInsertRowid;

  spec.run(
    first,
    0,
    "*",
  );

  spec.run(
    first,
    3,
    "",
  );

  for (let index = 0; index < 105; index += 1) {
    spec.run(
      first,
      (index + 2) * 3,
      `name${index}`,
    );
  }

  spec.run(
    first,
    400,
    "same",
  );

  spec.run(
    first,
    500,
    "same",
  );

  const duplicate = edge.run(
    "app",
    "import",
    null,
  ).lastInsertRowid;

  spec.run(
    duplicate,
    0,
    "same",
  );

  spec.run(
    duplicate,
    1,
    "name0",
  );

  const cross = edge.run(
    "app",
    "import",
    "other",
  ).lastInsertRowid;

  spec.run(
    cross,
    0,
    "same",
  );

  spec.run(
    cross,
    1,
    "*",
  );

  const explicit = edge.run(
    "app",
    "import",
    "app",
  ).lastInsertRowid;

  spec.run(
    explicit,
    0,
    "same",
  );

  const other = edge.run(
    "other",
    "import",
    null,
  ).lastInsertRowid;

  spec.run(
    other,
    0,
    "foreign",
  );
}
