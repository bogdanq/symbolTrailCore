import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { openIndex } from "../../../src/sqlite/open.ts";
import type { Suggestion, SuggestResult } from "../src/api/search/types.ts";
import { searchMiddleware } from "./search.ts";

describe("suggestion cursor HTTP → SQLite → JSON", () => {
  let root = "";
  let origin = "";
  let server: Server;

  const worlds = Array.from(
    { length: 120 },
    (_, index) => `world${String(index).padStart(3, "0")}`,
  );

  const repos = Array.from(
    { length: 120 },
    (_, index) => `repo${String(index).padStart(3, "0")}`,
  );

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "ui-suggestions-"));
    await mkdir(path.join(root, ".SymbolTrail"));

    await writeFile(
      path.join(root, ".SymbolTrail/index-roots.json"),
      JSON.stringify({
        db: [...worlds, "alpha", "zeta"].map((name) => ({ root: name })),
      }),
    );

    for (const world of ["alpha", "zeta"]) {
      const db = openIndex(
        path.join(
          root,
          ".SymbolTrail/db",
          world,
          "index.sqlite",
        ),
      );

      try {
        for (const repo of repos) {
          db.prepare("INSERT INTO repo(name, root, at) VALUES (?, ?, '')").run(
            repo,
            root,
          );
        }

        const paths = [
          "file",
          "file\uE000",
          "file\u{10000}",
          "xfile",
          ...Array.from(
            { length: 120 },
            (_, index) => `file${String(index).padStart(3, "0")}`,
          ),
        ];

        for (const repo of repos.slice(0, 2)) {
          for (const file of paths) {
            db.prepare(
              "INSERT INTO file(repo, id, abs_path) VALUES (?, ?, '')",
            ).run(repo, file);
          }
        }
      }

      finally {
        db.close();
      }
    }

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

  async function request(
    params: Record<string, string>,
  ): Promise<SuggestResult> {
    const response = await fetch(
      `${origin}/api/search/suggest?${new URLSearchParams(params)}`,
    );

    assert.equal(response.status, 200);

    return (await response.json()) as SuggestResult;
  }

  async function all(params: Record<string, string>): Promise<SuggestResult[]> {
    const pages: SuggestResult[] = [];
    let cursor: string | null = null;

    do {
      const page = await request({
        ...params,
        ...(cursor === null ? {} : { cursor }),
      });

      pages.push(page);
      assert.ok(pages.length < 1_000, "cursor must make progress");
      cursor = page.nextCursor;
    } while (cursor !== null);

    const items = pages.flatMap((page) => page.items);

    assert.equal(new Set(items.map((item) => item.id)).size, items.length);

    return pages;
  }

  it("continues worlds and same-name repositories across worlds without duplicates", async () => {
    const worldPages = await all({ kind: "world", value: "world" });

    assert.deepEqual(
      worldPages.map((page) => page.items.length),
      [50, 50, 20],
    );

    assert.deepEqual(
      worldPages.flatMap((page) => page.items.map((item) => item.value)),
      worlds,
    );

    const repoPages = await all({
      q: "world:alpha world:zeta repo:repo000",
      kind: "repo",
      value: "repo",
      pageSize: "7",
    });

    const expected = repos.slice(1).flatMap((repo) => [
      [repo, "alpha"],
      [repo, "zeta"],
    ]);

    assert.deepEqual(
      repoPages.flatMap((page) =>
        page.items.map((item) => [item.value, item.hint]),
      ),
      expected,
    );
  });

  it("filters before LIMIT and keeps SQL binary order at every file cursor boundary", async () => {
    const params = {
      q: "world:alpha world:zeta repo:repo000 repo:repo001 file:file000",
      kind: "file",
      value: "file",
      pageSize: "3",
    };

    const pages = await all(params);

    const items = pages.flatMap((page) => page.items);

    const paths = [
      "file",
      ...Array.from(
        { length: 119 },
        (_, index) => `file${String(index + 1).padStart(3, "0")}`,
      ),
      "file\uE000",
      "file\u{10000}",
      "xfile",
    ];

    const expected = paths.flatMap((file) =>
      repos
        .slice(0, 2)
        .flatMap((repo) =>
          ["alpha", "zeta"].map((world) => [file, `${world} / ${repo}`]),
        ),
    );

    assert.deepEqual(
      items.map((item) => [item.value, item.hint]),
      expected,
    );

    assert.deepEqual(await request(params), pages[0]);

    const selected = paths.map((file) => `file:${file}`).join(" ");

    const remaining = await request({
      ...params,
      q: `world:alpha world:zeta repo:repo000 ${selected}`,
      pageSize: "1",
    });

    assert.deepEqual(
      remaining.items.map((item) => item.value),
      ["file000"],
    );

    assert.ok(remaining.nextCursor);
  });

  it("keeps exact and prefix matches ahead of substrings from earlier worlds", async () => {
    const pages = await all({
      q: "world:alpha world:zeta repo:repo000",
      kind: "file",
      value: "file",
      pageSize: "1",
    });

    const items = pages.flatMap((page) => page.items);

    assert.deepEqual(
      items.slice(0, 2).map((item) => [item.value, item.hint]),
      [
        ["file", "alpha / repo000"],
        ["file", "zeta / repo000"],
      ],
    );

    assert.deepEqual(
      items.slice(-2).map((item) => item.value),
      ["xfile", "xfile"],
    );
  });

  it("rejects malformed cursors and cursors reused with a different scope, value or kind", async () => {
    const params = {
      q: "world:alpha repo:repo000",
      kind: "file",
      value: "file",
      pageSize: "1",
    };

    const page = await request(params);
    assert.ok(page.nextCursor);

    for (const extra of [
      { cursor: "invalid" },
      { cursor: page.nextCursor, value: "other" },
      { cursor: page.nextCursor, q: "world:zeta repo:repo000" },
      { cursor: page.nextCursor, kind: "repo" },
    ]) {
      const response = await fetch(
        `${origin}/api/search/suggest?${new URLSearchParams({ ...params, ...extra })}`,
      );

      assert.equal(response.status, 400);

      assert.match(
        ((await response.json()) as { message: string }).message,
        /курсор/,
      );
    }
  });

  it("clamps page size and reports an empty final selection", async () => {
    const capped = await request({
      kind: "world",
      value: "world",
      pageSize: "999",
    });

    assert.equal(capped.items.length, 100);
    assert.ok(capped.nextCursor);

    const empty = await request({
      kind: "file",
      q: "world:alpha repo:unknown",
      value: "file",
    });

    assert.deepEqual(empty.items, [] satisfies Suggestion[]);
    assert.equal(empty.nextCursor, null);
    assert.equal(empty.emptyLabel, "ничего не найдено");
  });
});
