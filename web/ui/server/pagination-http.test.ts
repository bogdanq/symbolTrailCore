import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer, type Server } from "node:http";
import { before, after, it } from "node:test";
import { openIndex, type IndexDb } from "../../../src/sqlite/open.ts";
import type { GraphPage, NodeDetail } from "../src/api/graph/types.ts";
import type { Page, CursorPage } from "../src/api/common/types.ts";
import type {
  SymbolCommit,
  SymbolPlace,
  SimilarPage,
} from "../src/api/symbols/types.ts";
import type { SourceSlice } from "../src/api/source/types.ts";
import { slicesMiddleware } from "./slices.ts";
import { repoRoot } from "./sql-util.ts";
import { seedFacts } from "./test/facts.ts";

let dir = "";
let origin = "";
let db: IndexDb;
let server: Server;

before(async () => {
  const databases = path.join(repoRoot, ".SymbolTrail/db");
  fs.mkdirSync(databases, { recursive: true });
  dir = fs.mkdtempSync(path.join(databases, "test-pagination-http-"));
  const source = path.join(dir, "a.js");

  fs.writeFileSync(
    source,
    Array.from({ length: 1001 }, (_, index) => `foo(${index})`).join("\n"),
  );

  db = openIndex(path.join(dir, "index.sqlite"));

  db.exec(`INSERT INTO repo (name, root, at) VALUES ('app', '/app', '');
    INSERT INTO file (repo, id, abs_path, size) VALUES ('app', 'b.js', '/missing/b.js', 1);
    INSERT INTO "commit" (repo, sha, author, at, message) VALUES
      ('app', 'first', 'A', '2026-01-02', 'first'), ('app', 'second', 'A', '2026-01-01', 'second');
    INSERT INTO sha_point (repo, sha, file, symbol) VALUES ('app', 'first', 'a.js', 'foo'), ('app', 'second', 'a.js', 'foo');
    INSERT INTO commit_issue (repo, sha, issue_id) VALUES ('app', 'first', 'I-1'), ('app', 'first', 'I-2');`);

  db.prepare(
    "INSERT INTO file (repo, id, abs_path, size) VALUES ('app', 'a.js', ?, 100)",
  ).run(source);

  db.exec(`INSERT INTO file_edge (repo, from_file, to_file, kind) VALUES ('app', 'a.js', 'b.js', 'import');
    INSERT INTO decl_line (repo, symbol, file, line_start, line_end) VALUES ('app', 'foo', 'a.js', 1, 3), ('app', 'bar', 'a.js', 5, 7);`);

  seedFacts(
    db,
    "app",
    {
      "a.js": {
        facts: [
          { role: "decl", name: "foo", symbol: "foo", line: 1 },
          {
            role: "call",
            name: "bar",
            symbol: "call",
            line: 2,
            origin: { file: "a.js", symbol: "bar" },
          },
          { role: "decl", name: "bar", symbol: "bar", line: 5 },
        ],
      },
    },
  );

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
  fs.rmSync(dir, { recursive: true, force: true });
});

async function read<T>(
  kind: string,
  params: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(
    `${origin}/${kind}?${new URLSearchParams({ repo: "app", file: "a.js", symbol: "foo", ...params })}`,
  );

  assert.equal(response.status, 200);

  return (await response.json()) as T;
}

it("serves independent commit and issue pages through middleware", async () => {
  const commits = await read<Page<SymbolCommit>>("symbol-commits", {
    pageSize: "1",
  });

  assert.equal(commits.total, 2);
  assert.equal(commits.items[0]?.sha, "first");
  assert.deepEqual(commits.items[0]?.issues, ["I-1"]);
  assert.equal(commits.items[0]?.nextCursor, "I-1");

  const next = await read<CursorPage<string>>("commit-issues", {
    sha: "first",
    cursor: "I-1",
    pageSize: "1",
  });

  assert.deepEqual(next, { items: ["I-2"], nextCursor: null });

  assert.equal(
    (
      await read<Page<SymbolCommit>>("symbol-commits", {
        page: "1",
        pageSize: "1",
      })
    ).items[0]?.sha,
    "second",
  );
});

it("serves the full graph, point metrics and explicit bad requests", async () => {
  const response = await fetch(`${origin}/graph?kind=world-files`);

  assert.equal(response.status, 200);
  const graph = (await response.json()) as GraphPage;
  assert.equal(graph.totalNodes, 2);
  assert.deepEqual(graph.edges, [{ from: "app:a.js", to: "app:b.js" }]);
  const node = await read<NodeDetail>("node", { id: "foo" });
  assert.equal(node.decl?.name, "foo");
  assert.equal(node.fanOut, 1);
  assert.equal((await read<NodeDetail>("node", { id: "bar" })).fanIn, 1);

  assert.equal((await fetch(`${origin}/graph?kind=missing`)).status, 400);
});

it("opens symbol details by a usage position and preserves id-based requests", async () => {
  const usage = await read<NodeDetail>("node", { line: "2" });
  assert.equal(usage.decl?.symbol, "foo");
  assert.equal(usage.fanOut, 1);
  const byId = await read<NodeDetail>("node", { id: "bar", line: "0" });
  assert.equal(byId.decl?.symbol, "bar");

  for (const line of ["0", "-1", "1.5", "bad"]) {
    const response = await fetch(
      `${origin}/node?repo=app&file=a.js&line=${line}`,
    );

    assert.equal(response.status, 400);
  }

  const missing = await fetch(`${origin}/node?repo=app&file=missing.ts&line=1`);
  assert.equal(missing.status, 404);
  assert.equal((await read<NodeDetail>("node", { line: "999" })).decl, null);
});

it("resolves graph export doors to declarations and serves their source", async () => {
  seedFacts(
    db,
    "app",
    {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "arg",
            symbol: "bar/arg",
            line: 5,
            declKind: "parameter",
          },
        ],
      },
    },
  );

  db.exec(`INSERT INTO export (repo, file, name, decl_file, line) VALUES
    ('app', 'a.js', 'bar', 'a.js', 5),
    ('app', 'b.js', 'nested/alias', 'a.js', 5);`);

  for (const id of ["door/a.js/bar", "door/a.js/nested/alias"]) {
    const node = await read<NodeDetail>("node", { id });
    assert.equal(node.decl?.symbol, "bar");
    assert.equal(node.decl?.file, "a.js");
    assert.equal(node.fanIn, 1);

    const source = await read<SourceSlice>("source", {
      file: node.decl!.file,
      line: String(node.decl!.line),
    });

    assert.match(source.text, /foo\(4\)/);
  }

  assert.equal(
    (await read<NodeDetail>("node", { id: "door/a.js/missing" })).decl,
    null,
  );
});

it("serves numbered source ranges and places with snippets without eager vectors", async () => {
  const source = await read<SourceSlice>("source", {
    start: "201",
    count: "200",
  });

  assert.equal(source.startLine, 201);
  assert.equal(source.endLine, 400);
  assert.equal(source.totalLines, 1001);
  assert.equal(source.text.split("\n")[0], "foo(200)");

  const places = await read<Page<SymbolPlace>>("symbol-places", {
    symbol: "bar",
  });

  assert.equal(places.total, 1);
  assert.equal(places.items[0]?.position, 0);
  assert.ok(places.items[0]?.id);
  assert.match(places.items[0]?.source?.text ?? "", /foo\(1\)/);
  const similar = await read<SimilarPage>("symbol-similar");
  assert.equal(similar.hasVector, false);
  assert.deepEqual(similar.items, []);
});
