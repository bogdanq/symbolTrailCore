import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { openIndex } from "../../../src/sqlite/open.ts";
import type { SearchPage, SuggestResult } from "../src/api/search/types.ts";
import { searchMiddleware } from "./search.ts";

describe("search HTTP → SQLite → source → JSON", () => {
  let root = "";
  let server: Server;
  let origin = "";

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "ui-search-"));
    await mkdir(path.join(root, ".SymbolTrail"));

    await writeFile(
      path.join(root, ".SymbolTrail/index-roots.json"),
      JSON.stringify({
        db: ["zeta", "alpha", "empty", "missing", "old"].map((name) => ({
          root: name,
        })),
      }),
    );

    await seed(root);

    server = createServer((req, res) => {
      if (
        !searchMiddleware(
          req,
          res,
          root,
        )
      ) {
        res.writeHead(404).end();
      }
    });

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
    if (server) {
      server.closeAllConnections();

      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }

    await rm(root, { recursive: true, force: true });
  });

  async function search(
    q: string,
    extra: Record<string, string> = {},
  ): Promise<SearchPage> {
    const params = new URLSearchParams({ q, ...extra });
    const response = await fetch(`${origin}/api/search?${params}`);
    assert.equal(response.status, 200);

    return (await response.json()) as SearchPage;
  }

  async function suggest(
    q: string,
    kind: string,
    value: string,
  ): Promise<SuggestResult> {
    const params = new URLSearchParams({ q, kind, value });
    const response = await fetch(`${origin}/api/search/suggest?${params}`);
    assert.equal(response.status, 200);

    return (await response.json()) as SuggestResult;
  }

  it("keeps case-insensitive literal OR matching and exact line numbers", async () => {
    const page = await search("world:alpha repo:web file:a.js FOO() ПРИВЕТ");

    assert.equal(page.total, 3);
    assert.equal(page.unit, "hits");

    assert.deepEqual(
      page.groups[0]?.hits.map((hit) => [hit.line, hit.text]),
      [
        [2, "foo();"],
        [4, "const привет = 1;"],
        [5, "FOO();"],
      ],
    );

    assert.equal((await search("world:alpha file:a.js .*")).total, 0);
  });

  it("uses OR within a tag kind and AND between kinds", async () => {
    const page = await search(
      "world:alpha world:zeta repo:web repo:ui file:a.js file:b.js foo",
    );

    assert.deepEqual(
      page.groups.map((group) => [group.world, group.repo, group.path]),
      [
        ["alpha", "ui", "b.js"],
        ["alpha", "web", "a.js"],
        ["zeta", "web", "a.js"],
      ],
    );
  });

  it("matches partial paths, aliases and Unicode while keeping drafts out of search", async () => {
    const page = await search("индекс:ALPHA репо:web файл:a. foo");
    assert.equal(page.total, 3);

    const pending = await search("world:alpha repo:web file:a.js", {
      draft: "must-not-search",
    });

    assert.equal(pending.total, 1);
    assert.equal(pending.groups[0]?.path, "a.js");

    const unicode = await suggest(
      "world:alpha",
      "file",
      "ФАЙЛ",
    );

    assert.equal(unicode.items[0]?.value, "Файл.ts");
  });

  it("returns first six lines without text terms and counts files", async () => {
    const page = await search("world:alpha repo:web file:a.js");

    assert.equal(page.total, 1);
    assert.equal(page.unit, "files");
    assert.equal(page.groups[0]?.hits.length, 6);
    assert.equal(page.groups[0]?.hits[0]?.line, 1);
  });

  it("paginates 120 matching lines into 50/50/20 without duplicate hits", async () => {
    const query = "world:alpha repo:web file:many.ts needle";
    const first = await search(query);
    const middle = await search(query, { page: "1" });
    const last = await search(query, { page: "2" });

    assert.equal(first.total, 120);
    assert.equal(first.pageSize, 50);

    assert.deepEqual(
      [first, middle, last].map((page) => page.groups[0]?.hits.length),
      [50, 50, 20],
    );

    const numbers = [first, middle, last].flatMap((page) =>
      page.groups.flatMap((group) => group.hits.map((hit) => hit.line)),
    );

    assert.equal(new Set(numbers).size, 120);

    assert.deepEqual(
      numbers,
      Array.from({ length: 120 }, (_, index) => index + 1),
    );

    assert.deepEqual(await search(query, { page: "1" }), middle);
    const past = await search(query, { page: "3" });
    assert.equal(past.total, 120);
    assert.deepEqual(past.groups, []);
  });

  it("paginates files independently of the six-line previews", async () => {
    const first = await search("world:alpha repo:pages");
    const second = await search("world:alpha repo:pages", { page: "1" });

    assert.equal(first.total, 55);
    assert.equal(first.groups.length, 50);
    assert.equal(second.groups.length, 5);
    assert.equal(second.groups[4]?.path, "file54.js");
  });

  it("keeps ordered pages across read batches, mixed line endings and a large source", async () => {
    const hits: [string, number, string][] = [];

    for (let page = 0; page < 7; page += 1) {
      const result = await search(
        "world:alpha repo:web file:bulk- batchNeedle",
        {
          page: String(page),
          pageSize: "17",
        },
      );

      assert.equal(result.total, 107);

      hits.push(
        ...result.groups.flatMap((group) =>
          group.hits.map((hit): [string, number, string] => [
            group.path,
            hit.line,
            hit.text,
          ]),
        ),
      );
    }

    const expected: [string, number, string][] = [];

    for (let index = 0; index < 35; index += 1) {
      const file = `bulk-${String(index).padStart(2, "0")}.ts`;

      expected.push(
        [file, 1, `batchNeedle ${index} first`],
        [file, 3, `BATCHNEEDLE ${index} middle`],
        [file, 4, `batchNeedle ${index} last`],
      );
    }

    expected.push(
      ["bulk-large.ts", 2, "BATCHNEEDLE large"],
      ["bulk-large.ts", 4, "batchNeedle tail"],
    );

    assert.deepEqual(hits, expected);
  });

  it("reads current source content again after a file changes", async () => {
    const file = path.join(root, "alpha-web-bulk-00.ts");
    const query = "world:alpha repo:web file:bulk-00.ts updatedNeedle";
    assert.equal((await search(query)).total, 0);
    await writeFile(file, "updatedNeedle\r\nUPDATEDNEEDLE");

    try {
      const result = await search(query);
      assert.equal(result.total, 2);

      assert.deepEqual(
        result.groups[0]?.hits.map((hit) => hit.line),
        [1, 2],
      );
    }

    finally {
      await writeFile(
        file,
        "batchNeedle 0 first\n\nBATCHNEEDLE 0 middle\nbatchNeedle 0 last\n",
      );
    }
  });

  it("keeps empty files discoverable", async () => {
    const page = await search("world:alpha repo:web file:empty.js");

    assert.equal(page.total, 1);

    assert.deepEqual(
      page.groups[0]?.hits.map((hit) => hit.text),
      [""],
    );
  });

  it("keeps the existing unused=prod declaration criterion", async () => {
    const page = await search("world:alpha repo:web", { unused: "prod" });

    assert.equal(page.unit, "hits");

    assert.deepEqual(
      page.groups.flatMap((group) => group.hits.map((hit) => hit.text)),
      ["dead dead()", "testOnly testOnly()"],
    );

    const last = await search("world:alpha repo:web", {
      unused: "prod",
      page: "1",
      pageSize: "1",
    });

    assert.equal(last.total, 2);
    assert.equal(last.groups[0]?.hits[0]?.text, "testOnly testOnly()");
  });

  it("suggests real worlds and excludes already selected values", async () => {
    const suggestions = await suggest(
      "world:alpha",
      "world",
      "a",
    );

    assert.deepEqual(
      suggestions.items.map((item) => item.value),
      ["zeta"],
    );

    const repos = await suggest(
      "world:alpha repo:web",
      "repo",
      "",
    );

    assert.deepEqual(
      repos.items.map((item) => item.value),
      ["pages", "ui"],
    );

    assert.equal(repos.items[0]?.hint, "alpha");
  });

  it("scopes file suggestions, ranks paths and caps the server response", async () => {
    const files = await suggest(
      "world:alpha repo:web",
      "file",
      "a.js",
    );

    assert.equal(files.items[0]?.value, "a.js");
    assert.ok(files.items.every((item) => item.hint === "alpha / web"));

    const taken = await suggest(
      "world:alpha repo:web file:a.js",
      "file",
      "a.js",
    );

    assert.deepEqual(taken.items, []);

    const many = await suggest(
      "world:alpha repo:pages",
      "file",
      "file",
    );

    assert.equal(many.items.length, 50);
    assert.ok(many.nextCursor);
  });

  it("keeps a higher-ranked file from a later world when earlier candidates overflow", async () => {
    const files = await suggest(
      "world:alpha world:zeta",
      "file",
      "file",
    );

    assert.equal(files.items.length, 50);
    assert.equal(files.items[0]?.value, "file");
    assert.equal(files.items[0]?.hint, "zeta / web");
    assert.ok(files.nextCursor);
  });

  it("suggests predicates without accessing the databases", async () => {
    const response = await fetch(`${origin}/api/search/suggest?value=реп`);
    const body = (await response.json()) as SuggestResult;

    assert.equal(body.items[0]?.value, "repo");
  });

  it("returns empty selections and normalizes invalid page inputs", async () => {
    assert.equal((await search("world:empty foo")).total, 0);
    assert.equal((await search("world:unknown foo")).total, 0);
    assert.equal((await search("")).total, 0);

    const page = await search("world:alpha file:a.js foo", {
      page: "-1",
      pageSize: "999",
    });

    assert.equal(page.page, 0);
    assert.equal(page.pageSize, 100);
  });

  it("returns empty pages for missing databases and incompatible schemas", async () => {
    for (const world of ["missing", "old"]) {
      const page = await search(`world:${world} foo`, {
        page: "2",
        pageSize: "7",
      });

      assert.deepEqual(page, {
        groups: [],
        total: 0,
        page: 2,
        pageSize: 7,
        unit: "hits",
      });

      const unused = await search(`world:${world} repo:web`, {
        unused: "prod",
      });

      assert.equal(unused.total, 0);
      assert.deepEqual(unused.groups, []);
    }
  });

  it("paginates ready indexes across missing and incompatible databases", async () => {
    const query = "repo:web file:a.js foo";
    const first = await search(query, { pageSize: "3" });
    const second = await search(query, { pageSize: "3", page: "1" });

    assert.equal(first.total, 4);
    assert.equal(second.total, 4);

    assert.deepEqual(
      [first, second].map((page) =>
        page.groups.map((group) => [group.world, group.hits.length]),
      ),
      [[["alpha", 3]], [["zeta", 1]]],
    );
  });

  it("skips missing and incompatible databases in repository and file suggestions", async () => {
    for (const world of ["missing", "old"]) {
      for (const kind of ["repo", "file"]) {
        const page = await suggest(
          `world:${world}`,
          kind,
          "",
        );

        assert.deepEqual(page.items, []);
        assert.equal(page.nextCursor, null);
      }
    }

    const repos = await suggest(
      "",
      "repo",
      "web",
    );

    assert.deepEqual(
      repos.items.map((item) => [item.value, item.hint]),
      [
        ["web", "alpha"],
        ["web", "zeta"],
      ],
    );

    const files = await suggest(
      "repo:web",
      "file",
      "a.js",
    );

    assert.deepEqual(
      files.items.map((item) => [item.value, item.hint]),
      [
        ["a.js", "alpha / web"],
        ["a.js", "zeta / web"],
      ],
    );
  });

  it("reports unreadable source files and rejects unsupported methods", async () => {
    const response = await fetch(
      `${origin}/api/search?${new URLSearchParams({ q: "world:zeta repo:gone foo" })}`,
    );

    const body = (await response.json()) as { code: string };
    assert.equal(response.status, 500);
    assert.equal(body.code, "ioError");

    assert.equal(
      (await fetch(`${origin}/api/search`, { method: "POST" })).status,
      405,
    );
  });
});

async function seed(root: string): Promise<void> {
  for (const world of ["alpha", "zeta", "empty", "old"]) {
    const db = openIndex(
      path.join(
        root,
        ".SymbolTrail/db",
        world,
        "index.sqlite",
      ),
    );

    try {
      if (world === "old") {
        db.exec("UPDATE schema_meta SET version = 0");

        continue;
      }

      if (world === "empty") {
        continue;
      }

      const repos =
        world === "alpha" ? ["web", "ui", "pages"] : ["web", "gone"];

      for (const repo of repos) {
        db.prepare("INSERT INTO repo(name, root, at) VALUES (?, ?, ?)").run(
          repo,
          root,
          "2026-01-01",
        );
      }

      const entries =
        world === "alpha"
          ? [
              [
                "web",
                "a.js",
                "// comment\nfoo();\nconst food = 1;\nconst привет = 1;\nFOO();\nline6\nline7",
                null,
              ],
              [
                "web",
                "many.ts",
                Array.from(
                  { length: 120 },
                  (_, index) => `needle ${index}`,
                ).join("\n"),
                null,
              ],
              ["web", "empty.js", "", null],
              ["web", "Файл.ts", "const значение = 1;", null],
              ["ui", "b.js", "foo();", null],
              ["web", "a.test.js", "testOnly();", "test"],
              ...Array.from({ length: 35 }, (_, index) => {
                const newline = ["\n", "\r\n", "\r"][index % 3];

                return [
                  "web",
                  `bulk-${String(index).padStart(2, "0")}.ts`,
                  [
                    `batchNeedle ${index} first`,
                    "",
                    `BATCHNEEDLE ${index} middle`,
                    `batchNeedle ${index} last`,
                    "",
                  ].join(newline),
                  null,
                ];
              }),
              [
                "web",
                "bulk-large.ts",
                `${"x".repeat(65535)}\r\nBATCHNEEDLE large\r${"x".repeat(1024 * 1024)}\nbatchNeedle tail`,
                null,
              ],
              ...Array.from({ length: 55 }, (_, index) => [
                "pages",
                `file${String(index).padStart(2, "0")}.js`,
                "const x = 1;",
                null,
              ]),
            ]
          : [
              ["web", "a.js", "foo();", null],
              ["web", "file", "const x = 1;", null],
            ];

      for (const [repo, file, text, tag] of entries) {
        assert.ok(repo !== null && file !== null && text !== null);
        const absolute = path.join(root, `${world}-${repo}-${file}`);
        await writeFile(absolute, text);

        db.prepare(
          "INSERT INTO file(repo, id, abs_path, tag) VALUES (?, ?, ?, ?)",
        ).run(
          repo,
          file,
          absolute,
          tag,
        );
      }

      if (world === "zeta") {
        db.prepare("INSERT INTO file(repo, id, abs_path) VALUES (?, ?, ?)").run(
          "gone",
          "gone.js",
          path.join(root, "missing-source.js"),
        );

        continue;
      }

      db.exec(`
        INSERT INTO fact_file(repo, file)
          SELECT repo, id FROM file WHERE repo = 'web';
        INSERT INTO fact_string(value)
          VALUES ('dead'), ('testOnly'), ('live'), ('testCall'), ('prodCall');
      `);

      for (const [index, name] of ["dead", "testOnly", "live"].entries()) {
        const fact = db
          .prepare(
            `INSERT INTO fact_data(repo, file_id, line, role, name, symbol_id)
              SELECT 'web', ff.id, ?, 'decl', ?, s.id
              FROM fact_file ff, fact_string s
              WHERE ff.repo = 'web' AND ff.file = 'a.js' AND s.value = ?`,
          )
          .run(
            index + 1,
            name,
            name,
          );

        db.prepare("INSERT INTO decl(fact_id, signature) VALUES (?, ?)").run(
          fact.lastInsertRowid,
          `${name}()`,
        );
      }

      db.exec(`
        INSERT INTO fact_data(
          repo, file_id, line, role, name, symbol_id, origin_symbol_id
        )
        SELECT 'web', ff.id, 1, 'call', 'testOnly', s.id, target.id
        FROM fact_file ff, fact_string s, fact_string target
        WHERE ff.repo = 'web' AND ff.file = 'a.test.js'
          AND s.value = 'testCall' AND target.value = 'testOnly';
        INSERT INTO fact_data(
          repo, file_id, line, role, name, symbol_id, origin_symbol_id
        )
        SELECT 'web', ff.id, 8, 'call', 'live', s.id, target.id
        FROM fact_file ff, fact_string s, fact_string target
        WHERE ff.repo = 'web' AND ff.file = 'a.js'
          AND s.value = 'prodCall' AND target.value = 'live';
      `);
    }

    finally {
      db.close();
    }
  }
}
