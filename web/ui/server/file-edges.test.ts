import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { openIndex } from "../../../src/sqlite/open.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page, CursorPage } from "../src/api/common/types.ts";
import type { FileEdgeRow, FileEdgeName } from "../src/api/files/types.ts";
import { slicesMiddleware } from "./slices.ts";
import { repoRoot } from "./sql-util.ts";

describe("file edges HTTP → SQLite → JSON", () => {
  let dir = "";
  let world = "";
  let origin = "";
  let server: Server;

  before(async () => {
    const databases = path.join(repoRoot, ".SymbolTrail/db");
    mkdirSync(databases, { recursive: true });
    dir = mkdtempSync(path.join(databases, "test-file-edges-"));
    world = path.basename(dir);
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
    origin = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    server?.closeAllConnections();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    rmSync(dir, { recursive: true, force: true });
  });

  async function page(
    direction: string,
    extra: Record<string, string> = {},
  ): Promise<Page<FileEdgeRow>> {
    const params = new URLSearchParams({
      repo: "alpha",
      file: "same.js",
      direction,
      ...extra,
    });

    const response = await fetch(
      `${origin}/api/w/${world}/file-edges?${params}`,
    );

    assert.equal(response.status, 200);

    return (await response.json()) as Page<FileEdgeRow>;
  }

  it("pages edges before joining names and retains repeated specifiers and declaration sites", async () => {
    const first = await page("out", { pageSize: "1" });
    const second = await page("out", { page: "1", pageSize: "1" });
    assert.equal(first.total, 59);
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0]?.names.length, 50);
    assert.equal(first.items[0]?.namesTotal, 181);
    assert.ok(first.items[0]?.namesCursor);
    assert.equal(first.items[0]?.names[0]?.name, "same");
    assert.equal(first.items[0]?.names[1]?.name, "same");
    assert.equal(first.items[0]?.names[1]?.line, 11);

    assert.deepEqual(first.items[0]?.names[0]?.declaration, {
      file: "decl.js",
      line: 37,
    });

    assert.equal(second.items.length, 1);
    assert.notEqual(first.items[0]?.id, second.items[0]?.id);
    assert.equal(second.items[0]?.names.length, 0);
    assert.deepEqual(await page("out", { pageSize: "1" }), first);
  });

  async function names(edgeId: number, params: Record<string, string> = {}) {
    return fetch(
      `${origin}/api/w/${world}/file-edge-names?${new URLSearchParams({ edgeId: String(edgeId), ...params })}`,
    );
  }

  it("continues bounded name pages by ord across gaps, duplicates and declaration metadata", async () => {
    const first = (await page("out", { pageSize: "1" })).items[0];
    assert.ok(first);
    assert.equal(first.names.length, 50);
    assert.equal(first.names[2]?.line, null);

    for (const pageSize of [1, 50, 100]) {
      const collected: FileEdgeName[] = [];
      let cursor: string | null = null;

      do {
        const response = await names(first.id, {
          pageSize: String(pageSize),
          ...(cursor === null ? {} : { cursor }),
        });

        assert.equal(response.status, 200);
        const result = (await response.json()) as CursorPage<FileEdgeName>;
        assert.ok(result.items.length <= pageSize);
        collected.push(...result.items);
        cursor = result.nextCursor;
      } while (cursor !== null);

      assert.equal(collected.length, 181);

      assert.deepEqual(
        collected.map((item) => item.ord),
        Array.from({ length: 181 }, (_, index) => index * 3),
      );

      assert.equal(collected[0]?.name, collected[1]?.name);

      assert.deepEqual(collected[100]?.declaration, {
        file: "decl.js",
        line: 37,
      });

      assert.equal(collected[2]?.line, null);
    }

    const response = await names(first.id, { cursor: first.namesCursor ?? "" });
    const next = (await response.json()) as CursorPage<FileEdgeName>;
    assert.equal(next.items.length, 50);
    assert.equal(next.items[0]?.ord, 150);
    const defaultResponse = await names(first.id);

    assert.equal(
      ((await defaultResponse.json()) as CursorPage<FileEdgeName>).items.length,
      50,
    );

    const cappedResponse = await names(first.id, { pageSize: "1000" });

    assert.equal(
      ((await cappedResponse.json()) as CursorPage<FileEdgeName>).items.length,
      100,
    );
  });

  it("rejects malformed or foreign cursors with 400 and distinguishes missing and empty edges", async () => {
    const first = (await page("out", { pageSize: "1" })).items[0];
    const empty = (await page("out", { pageSize: "1", page: "1" })).items[0];
    assert.ok(first && empty);

    for (const value of [
      `${first.namesCursor}!`,
      "bad",
      "",
      Buffer.from("null").toString("base64url"),
      ...["2", 2.5, -1, null, Number.MAX_SAFE_INTEGER + 1].map((after) =>
        Buffer.from(
          JSON.stringify({ world, edgeId: first.id, after }),
        ).toString("base64url"),
      ),
      Buffer.from(
        JSON.stringify({ world: "other", edgeId: first.id, after: 3 }),
      ).toString("base64url"),
      Buffer.from(
        JSON.stringify({ world, edgeId: empty.id, after: 3 }),
      ).toString("base64url"),
    ]) {
      assert.equal((await names(first.id, { cursor: value })).status, 400);
    }

    assert.equal((await names(999999)).status, 404);
    assert.equal((await names(1.5)).status, 400);
    const response = await names(empty.id);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { items: [], nextCursor: null });
  });

  it("returns 50/9 edges without duplicate ids and clamps the size to 100", async () => {
    const first = await page("out");
    const last = await page("out", { page: "1" });
    assert.deepEqual([first.items.length, last.items.length], [50, 9]);
    assert.equal(first.pageSize, 50);

    assert.equal(
      new Set([...first.items, ...last.items].map((edge) => edge.id)).size,
      59,
    );

    assert.equal((await page("out", { pageSize: "1000" })).pageSize, 100);
    const past = await page("out", { page: "99" });
    assert.equal(past.total, 59);
    assert.deepEqual(past.items, []);
  });

  it("scopes both directions by repo and keeps self loops and cross-repo groups", async () => {
    const outgoing = await page("out", { pageSize: "100" });
    const incoming = await page("in", { pageSize: "100" });
    assert.equal(incoming.total, 4);

    assert.deepEqual(
      incoming.items.map((edge) => edge.fromRepo),
      ["alpha", "alpha", "beta", "zeta"],
    );

    assert.deepEqual(
      outgoing.items.slice(-2).map((edge) => edge.toRepo),
      ["beta", "zeta"],
    );

    assert.equal(
      outgoing.items.every((edge) => edge.fromRepo === "alpha"),
      true,
    );

    const loop = outgoing.items.find(
      (edge) => edge.toRepo === "alpha" && edge.toFile === "same.js",
    );

    assert.ok(loop);

    assert.equal(
      incoming.items.some((edge) => edge.id === loop.id),
      true,
    );

    const absent = outgoing.items.find((edge) => edge.toFile === "absent.js");

    assert.ok(absent);
    assert.equal(absent.names[0]?.declaration, null);

    const cross = outgoing.items.find((edge) => edge.toRepo === "beta");

    assert.deepEqual(cross?.names[0]?.declaration, {
      file: "beta-decl.js",
      line: 91,
    });

    assert.deepEqual(
      (await page("out", { repo: "beta", pageSize: "100" })).items.map(
        (edge) => edge.fromRepo,
      ),
      ["beta"],
    );

    const again = await page("out", { pageSize: "1" });
    assert.equal(again.items[0]?.id, outgoing.items[0]?.id);
  });

  it("distinguishes missing file/direction from a valid empty list", async () => {
    assert.equal((await page("in", { file: "decl.js" })).total, 0);

    for (const extra of [
      { file: "missing.js" },
      { direction: "invalid" },
      { repo: "" },
    ]) {
      const params = new URLSearchParams({
        repo: "alpha",
        file: "same.js",
        direction: "out",
        ...extra,
      });

      const response = await fetch(
        `${origin}/api/w/${world}/file-edges?${params}`,
      );

      assert.equal(response.status, 404);
    }
  });
});

function seed(db: IndexDb): void {
  db.exec(`
    INSERT INTO repo (name, root, at) VALUES
      ('alpha','/alpha',''), ('beta','/beta',''), ('zeta','/zeta','');
    INSERT INTO file (repo, id, abs_path) VALUES
      ('alpha','same.js','/alpha/same.js'),
      ('alpha','aaa.js','/alpha/aaa.js'),
      ('alpha','decl.js','/alpha/decl.js'),
      ('beta','same.js','/beta/same.js'),
      ('zeta','same.js','/zeta/same.js');
    INSERT INTO export (repo, file, name, decl_file, line) VALUES
      ('alpha','aaa.js','same','decl.js',37),
      ('beta','same.js','same','beta-decl.js',91);
  `);

  const edge = db.prepare(
    "INSERT INTO file_edge (repo, from_file, to_file, kind, line, to_repo) VALUES (?, ?, ?, ?, ?, ?)",
  );

  const spec = db.prepare(
    "INSERT INTO edge_specifier (edge_id, ord, name, line) VALUES (?, ?, ?, ?)",
  );

  const many = edge.run(
    "alpha",
    "same.js",
    "aaa.js",
    "reexport",
    5,
    null,
  );

  for (let index = 0; index < 181; index += 1) {
    spec.run(
      many.lastInsertRowid,
      index * 3,
      index < 2 || index === 100 ? "same" : `name${index}`,
      index === 2 ? null : index + 10,
    );
  }

  edge.run(
    "alpha",
    "same.js",
    "aaa.js",
    "reexport",
    5,
    null,
  );

  edge.run(
    "alpha",
    "same.js",
    "same.js",
    "import",
    2,
    "alpha",
  );

  edge.run(
    "alpha",
    "aaa.js",
    "same.js",
    "import",
    2,
    null,
  );

  const absent = edge.run(
    "alpha",
    "same.js",
    "absent.js",
    "import",
    3,
    null,
  );

  spec.run(
    absent.lastInsertRowid,
    0,
    "unknown",
    null,
  );

  for (let index = 0; index < 53; index += 1) {
    edge.run(
      "alpha",
      "same.js",
      `file${index}.js`,
      "import",
      3,
      null,
    );
  }

  const cross = edge.run(
    "alpha",
    "same.js",
    "same.js",
    "import",
    4,
    "beta",
  );

  spec.run(
    cross.lastInsertRowid,
    0,
    "same",
    null,
  );

  edge.run(
    "alpha",
    "same.js",
    "same.js",
    "import",
    4,
    "zeta",
  );

  edge.run(
    "beta",
    "same.js",
    "same.js",
    "import",
    7,
    "alpha",
  );

  edge.run(
    "zeta",
    "same.js",
    "same.js",
    "import",
    7,
    "alpha",
  );
}
