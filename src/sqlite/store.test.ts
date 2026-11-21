/** writeRepo / readRepo на временном index.sqlite. buildFileGraph не нужен. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { ChunkMap } from "../code-index/chunk";
import type { GitMap, IssueMap } from "../code-index/git";
import type { Node } from "../code-index/file-graph";
import {
  SCHEMA_VERSION,
  openIndex,
  outEdgesChanged,
  planRepoWrite,
  readFactsMap,
  readOutgoingEdges,
  readRepo,
  readStoredRepoState,
  readPublication,
  removeUnselectedRepos,
  writeChunkVectors,
  writeRepo,
  type RepoMaps,
} from "./store.ts";

const emptyGit = (): GitMap => ({
  commits: {},
  blame: {},
  decl_lines: {},
  sha_points: {},
});

const emptyIssue = (): IssueMap => ({ issues: {}, commit_issue: {} });

const emptyChunk = (): ChunkMap => ({ chunks: [] });

/** Эталон хранения: float[768], не вызов модели. */
function vec768(head: number[]): number[] {
  const v = Array.from({ length: 768 }, () => 0);

  for (let i = 0; i < head.length; i++) v[i] = head[i]!;

  return v;
}

function node(id: string, absPath: string, extra: Partial<Node> = {}): Node {
  return {
    id,
    absPath,
    out: extra.out ?? [],
    in: [],
    exports: extra.exports ?? {},
    ...(extra.tag ? { tag: extra.tag } : {}),
  };
}

function maps(
  fileMap: Record<string, Node>,
  extra: Partial<RepoMaps> = {},
): RepoMaps {
  return {
    fileMap,
    factsMap: extra.factsMap ?? {},
    gitMap: extra.gitMap ?? emptyGit(),
    issueMap: extra.issueMap ?? emptyIssue(),
    chunkMap: extra.chunkMap ?? emptyChunk(),
    ...(extra.libs?.length ? { libs: extra.libs } : {}),
  };
}

function withDb(run: (file: string, db: ReturnType<typeof openIndex>) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "index-sqlite-"));
  const file = path.join(dir, "index.sqlite");
  const db = openIndex(file);

  try {
    run(file, db);
  }

  finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("openIndex", () => {
  it("rejects incompatible schemas without changing the existing database", () => {
    for (const version of [0, SCHEMA_VERSION - 1, SCHEMA_VERSION + 1]) {
      withDb((file, db) => {
        db.prepare("UPDATE schema_meta SET version = ?").run(version);

        db.exec(
          "CREATE TABLE preserved(value TEXT); INSERT INTO preserved VALUES ('keep');",
        );

        assert.throws(() => openIndex(file), /Удалите index\.sqlite/);

        assert.deepEqual(db.prepare("SELECT version FROM schema_meta").get(), {
          version,
        });

        assert.deepEqual(db.prepare("SELECT value FROM preserved").all(), [
          { value: "keep" },
        ]);
      });
    }
  });

  it("missing db drops leftover wal and shm before create", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "index-sqlite-"));
    const file = path.join(dir, "index.sqlite");
    fs.writeFileSync(`${file}-wal`, Buffer.alloc(0));
    fs.writeFileSync(`${file}-shm`, Buffer.alloc(32768));
    const db = openIndex(file);

    try {
      const row = db.prepare("SELECT version FROM schema_meta").get() as {
        version: number;
      };

      assert.equal(row.version, SCHEMA_VERSION);

      const cols = db.prepare("PRAGMA table_info(file)").all() as {
        name: string;
      }[];

      const names = new Set(cols.map((col) => col.name));
      assert.equal(names.has("size"), true);
      assert.equal(names.has("mtime_ns"), true);
      assert.equal(fs.existsSync(file), true);
    }

    finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("writeRepo / readRepo", () => {
  it("two repos both named a.js stay apart; in carries the importer repo", () => {
    withDb((file, db) => {
      const uiPath = path.join(path.dirname(file), "ui-a.js");
      const body = Buffer.from("export function foo() {}\n");
      fs.writeFileSync(uiPath, body);

      writeRepo(
        db,
        "ui",
        maps(
          {
            "a.js": node(
              "a.js",
              uiPath,
              {
                exports: { foo: { file: "a.js", line: 1 } },
              },
            ),
          },
          {
            factsMap: {
              "a.js": {
                facts: [
                  {
                    role: "decl",
                    name: "foo",
                    symbol: "a.js///foo/function",
                    line: 1,
                    declKind: "function",
                    signature: "function foo()",
                    span_start: 0,
                    span_end: 16,
                  },
                ],
              },
            },
            chunkMap: {
              chunks: [
                {
                  file: "a.js",
                  symbol: "a.js///foo/function",
                  line: 1,
                  span_start: 0,
                  span_end: 16,
                  text: "function foo()",
                  embedding: vec768([1, 2, 3]),
                },
              ],
            },
          },
        ),
        { root: "/ui", at: "t1", pkg: "@x/ui" },
      );

      writeRepo(
        db,
        "web",
        maps(
          {
            "a.js": node(
              "a.js",
              "/web/a.js",
              {
                out: [
                  {
                    to: "a.js",
                    kind: "import",
                    specifiers: ["foo"],
                    line: 1,
                    repo: "ui",
                  },
                ],
              },
            ),
          },
          {
            factsMap: {
              "a.js": {
                facts: [
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js///foo/call",
                    line: 2,
                    isNew: true,
                    args: ["x"],
                    likely: "imported",
                    origin: {
                      file: "a.js",
                      symbol: "a.js///foo/function",
                      repo: "ui",
                    },
                  },
                ],
              },
            },
          },
        ),
        { root: "/web", at: "t2" },
      );

      const ui = readRepo(db, "ui");
      const web = readRepo(db, "web");
      assert.ok(ui && web);
      assert.equal(ui.fileMap["a.js"]?.absPath, uiPath);
      assert.equal(web.fileMap["a.js"]?.absPath, "/web/a.js");
      assert.equal(ui.factsMap["a.js"]?.facts[0]?.role, "decl");
      assert.equal(web.factsMap["a.js"]?.facts[0]?.role, "call");
      assert.equal(ui.factsMap["a.js"]?.facts.length, 1);

      assert.deepEqual(web.factsMap["a.js"]?.facts[0]?.origin, {
        file: "a.js",
        symbol: "a.js///foo/function",
        repo: "ui",
      });

      assert.equal(web.factsMap["a.js"]?.facts[0]?.isNew, true);
      assert.deepEqual(web.factsMap["a.js"]?.facts[0]?.args, ["x"]);
      assert.equal(ui.factsMap["a.js"]?.facts[0]?.span_start, 0);
      assert.deepEqual(ui.chunkMap.chunks[0]?.embedding, vec768([1, 2, 3]));
      assert.equal(ui.chunkMap.chunks[0]?.text, "function foo()");

      assert.deepEqual(ui.fileMap["a.js"]?.in, [
        {
          from: "a.js",
          kind: "import",
          specifiers: ["foo"],
          line: 1,
          repo: "web",
        },
      ]);

      assert.deepEqual(web.fileMap["a.js"]?.out, [
        {
          to: "a.js",
          kind: "import",
          specifiers: ["foo"],
          line: 1,
          repo: "ui",
        },
      ]);

      assert.equal(ui.pkg, "@x/ui");
      assert.equal("pkg" in web, false);

      const hash = db
        .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
        .get("ui", "a.js") as {
        content_hash: string | null;
      };

      assert.equal(
        hash.content_hash,
        createHash("sha256").update(body).digest("hex"),
      );

      const missing = db
        .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
        .get("web", "a.js") as { content_hash: string | null };

      assert.equal(missing.content_hash, null);

      const homes = db
        .prepare("SELECT repo, origin_home FROM fact ORDER BY repo")
        .all() as { repo: string; origin_home: string }[];

      assert.deepEqual(homes, [
        { repo: "ui", origin_home: "ui" },
        { repo: "web", origin_home: "ui" },
      ]);

      const vector = db
        .prepare("SELECT chunk_id FROM chunk_vec WHERE repo = ?")
        .all("ui");

      assert.equal(vector.length, 1);
    });
  });

  it("keeps src/a.js and lib/a.js in one repo", () => {
    withDb((_file, db) => {
      writeRepo(
        db,
        "app",
        maps({
          "src/a.js": node(
            "src/a.js",
            "/app/src/a.js",
            {
              out: [
                {
                  to: "lib/a.js",
                  kind: "import",
                  specifiers: ["foo"],
                  line: 1,
                },
              ],
            },
          ),
          "lib/a.js": node("lib/a.js", "/app/lib/a.js"),
        }),
        { root: "/app", at: "t" },
      );

      const snap = readRepo(db, "app");
      assert.ok(snap);
      assert.equal(snap.fileMap["src/a.js"]?.absPath, "/app/src/a.js");
      assert.equal(snap.fileMap["lib/a.js"]?.absPath, "/app/lib/a.js");

      assert.deepEqual(snap.fileMap["lib/a.js"]?.in, [
        { from: "src/a.js", kind: "import", specifiers: ["foo"], line: 1 },
      ]);

      assert.equal("repo" in (snap.fileMap["lib/a.js"]?.in[0] ?? {}), false);
    });
  });

  it("two chunks with one symbol keep the later row", () => {
    withDb((_file, db) => {
      const symbol = "a.js///foo/function";

      writeRepo(
        db,
        "app",
        maps(
          { "a.js": node("a.js", "/app/a.js") },
          {
            chunkMap: {
              chunks: [
                {
                  file: "a.js",
                  symbol,
                  line: 1,
                  span_start: 0,
                  span_end: 8,
                  text: "function",
                },
                {
                  file: "a.js",
                  symbol,
                  line: 2,
                  span_start: 9,
                  span_end: 20,
                  text: "function foo()",
                },
              ],
            },
          },
        ),
        { root: "/app", at: "t" },
      );

      const snap = readRepo(db, "app");
      assert.equal(snap?.chunkMap.chunks.length, 1);
      assert.equal(snap?.chunkMap.chunks[0]?.text, "function foo()");
    });
  });

  it("sha_point without a commit row is not inserted", () => {
    withDb((_file, db) => {
      const gitMap = emptyGit();

      gitMap.sha_points.dead = [
        { file: "a.js", symbol: "a.js///foo/function" },
      ];

      writeRepo(
        db,
        "app",
        maps({ "a.js": node("a.js", "/app/a.js") }, { gitMap }),
        {
          root: "/app",
          at: "t",
        },
      );

      const snap = readRepo(db, "app");
      assert.deepEqual(snap?.gitMap.sha_points, {});
    });
  });

  it("second readRepo is cached until writeRepo", () => {
    withDb((_file, db) => {
      writeRepo(
        db,
        "app",
        maps({ "a.js": node("a.js", "/app/a.js") }),
        {
          root: "/app",
          at: "t1",
        },
      );

      const first = readRepo(db, "app");
      assert.equal(first?.meta.root, "/app");

      db.prepare("UPDATE repo SET root = ? WHERE name = ?").run(
        "/changed",
        "app",
      );

      const cached = readRepo(db, "app");
      assert.equal(cached, first);
      assert.equal(cached?.meta.root, "/app");

      writeRepo(
        db,
        "app",
        maps({ "a.js": node("a.js", "/app/a.js") }),
        {
          root: "/next",
          at: "t2",
        },
      );

      const next = readRepo(db, "app");
      assert.notEqual(next, first);
      assert.equal(next?.meta.root, "/next");
      assert.equal(next?.meta.at, "t2");
    });
  });

  for (const mode of ["full", "selective"] as const) {
    it(`${mode} write stores only own specifier lines`, () => {
      withDb((_file, db) => {
        const specifiers = [
          "foo",
          "constructor",
          "toString",
          "hasOwnProperty",
          "__proto__",
        ];

        const nameLine = { foo: 2, constructor: 3 };

        const input = maps({
          "a.js": node(
            "a.js",
            "/app/a.js",
            {
              out: [
                { to: "b.js", kind: "import", specifiers, line: 1, nameLine },
              ],
            },
          ),
          "b.js": node("b.js", "/app/b.js"),
        });

        if (mode === "selective") {
          writeRepo(
            db,
            "app",
            maps({
              "a.js": node("a.js", "/app/a.js"),
              "b.js": node("b.js", "/app/b.js"),
            }),
            { root: "/app", at: "before" },
          );
        }

        writeRepo(
          db,
          "app",
          input,
          { root: "/app", at: "after" },
          mode === "selective"
            ? { files: [], edges: ["a.js"], exports: [], blame: [], stamps: [] }
            : undefined,
        );

        const rows = db
          .prepare("SELECT name, line FROM edge_specifier ORDER BY ord")
          .all();

        assert.deepEqual(rows, [
          { name: "foo", line: 2 },
          { name: "constructor", line: 3 },
          { name: "toString", line: null },
          { name: "hasOwnProperty", line: null },
          { name: "__proto__", line: null },
        ]);

        assert.deepEqual(readRepo(db, "app")?.fileMap["a.js"]?.out, [
          { to: "b.js", kind: "import", specifiers, line: 1, nameLine },
        ]);

        assert.deepEqual(readOutgoingEdges(db, "app")["a.js"], [
          { to: "b.js", kind: "import", specifiers, line: 1, nameLine },
        ]);
      });
    });
  }

  it("specifier line round-trips and a lib card is one row for two calls", () => {
    withDb((_file, db) => {
      writeRepo(
        db,
        "app",
        maps(
          {
            "a.js": node(
              "a.js",
              "/app/a.js",
              {
                out: [
                  {
                    to: "b.js",
                    kind: "import",
                    specifiers: ["foo", "bar"],
                    line: 1,
                    nameLine: { foo: 2, bar: 3 },
                  },
                ],
              },
            ),
            "b.js": node("b.js", "/app/b.js"),
          },
          {
            factsMap: {
              "a.js": {
                facts: [
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js///foo/call",
                    line: 2,
                    lib: { pkg: "left", name: "foo", i: 0 },
                  },
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js//2/foo/call",
                    line: 3,
                    lib: { pkg: "left", name: "foo", i: 0 },
                  },
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js//3/foo/call",
                    line: 4,
                    lib: { pkg: "left", name: "foo", i: 1 },
                  },
                ],
              },
            },
            libs: [
              {
                pkg: "left",
                name: "foo",
                signature: "export function foo(n: number): number",
              },
              {
                pkg: "left",
                name: "foo",
                signature: "export function foo(s: string): string",
              },
            ],
          },
        ),
        { root: "/app", at: "t" },
      );

      const snap = readRepo(db, "app");

      assert.deepEqual(snap?.fileMap["a.js"]?.out, [
        {
          to: "b.js",
          kind: "import",
          specifiers: ["foo", "bar"],
          line: 1,
          nameLine: { foo: 2, bar: 3 },
        },
      ]);

      assert.deepEqual(snap?.fileMap["b.js"]?.in, [
        {
          from: "a.js",
          kind: "import",
          specifiers: ["foo", "bar"],
          line: 1,
          nameLine: { foo: 2, bar: 3 },
        },
      ]);

      const calls = snap?.factsMap["a.js"]?.facts ?? [];
      assert.equal(calls.length, 3);
      assert.deepEqual(calls[0]?.lib, { pkg: "left", name: "foo", i: 0 });
      assert.deepEqual(calls[1]?.lib, { pkg: "left", name: "foo", i: 0 });
      assert.deepEqual(calls[2]?.lib, { pkg: "left", name: "foo", i: 1 });

      for (const call of calls) assert.equal("signature" in call, false);

      assert.deepEqual(snap?.libs, [
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(n: number): number",
        },
        {
          pkg: "left",
          name: "foo",
          signature: "export function foo(s: string): string",
        },
      ]);
    });
  });

  it("selective write keeps stable fact/chunk rows; edge-only and blame-only update their slices", () => {
    withDb((file, db) => {
      const dir = path.dirname(file);
      const aPath = path.join(dir, "a.js");
      const bPath = path.join(dir, "b.js");
      fs.writeFileSync(aPath, "export function foo() {}\n");
      fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');

      const gitA: GitMap = {
        commits: {
          aaa111: { author: "a", at: "t0", message: "GRAPH-1 first" },
        },
        blame: { "a.js": [{ start: 1, end: 1, sha: "aaa111" }] },
        decl_lines: {
          "a.js///foo/function": {
            file: "a.js",
            symbol: "a.js///foo/function",
            line_start: 1,
            line_end: 1,
          },
        },
        sha_points: {
          aaa111: [{ file: "a.js", symbol: "a.js///foo/function" }],
        },
      };

      const firstMaps = maps(
        {
          "a.js": node(
            "a.js",
            aPath,
            { exports: { foo: { file: "a.js", line: 1 } } },
          ),
          "b.js": node(
            "b.js",
            bPath,
            {
              out: [
                { to: "a.js", kind: "import", specifiers: ["foo"], line: 1 },
              ],
            },
          ),
        },
        {
          factsMap: {
            "a.js": {
              facts: [
                {
                  role: "decl",
                  name: "foo",
                  symbol: "a.js///foo/function",
                  line: 1,
                  declKind: "function",
                  signature: "function foo()",
                  span_start: 0,
                  span_end: 16,
                },
              ],
            },
            "b.js": {
              facts: [
                {
                  role: "call",
                  name: "foo",
                  symbol: "b.js///foo/call",
                  line: 2,
                  origin: { file: "a.js", symbol: "a.js///foo/function" },
                },
              ],
            },
          },
          gitMap: gitA,
          issueMap: {
            issues: {
              "GRAPH-1": {
                id: "GRAPH-1",
                title: "first",
                status: "from-commit",
                url: "",
              },
            },
            commit_issue: { aaa111: ["GRAPH-1"] },
          },
          chunkMap: {
            chunks: [
              {
                file: "a.js",
                symbol: "a.js///foo/function",
                line: 1,
                span_start: 0,
                span_end: 16,
                text: "function foo()",
                embedding: vec768([1]),
              },
            ],
          },
        },
      );

      writeRepo(
        db,
        "app",
        firstMaps,
        { root: dir, at: "t1" },
      );

      const factA = db
        .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
        .all("app", "a.js") as { id: number }[];

      const chunkA = db
        .prepare(
          "SELECT id, text FROM chunk WHERE repo = ? AND file = ? ORDER BY id",
        )
        .all("app", "a.js") as { id: number; text: string }[];

      assert.equal(factA.length, 1);
      assert.equal(chunkA.length, 1);

      db.prepare("UPDATE repo SET head_sha = ? WHERE name = ?").run(
        "prevhead",
        "app",
      );

      const prev = readStoredRepoState(db, "app");
      assert.ok(prev);
      assert.equal(prev.headSha, "prevhead");
      assert.ok(prev.files["a.js"]?.contentHash);

      fs.writeFileSync(bPath, 'import { foo } from "./c.js";\nfoo();\n');
      const cPath = path.join(dir, "c.js");
      fs.writeFileSync(cPath, "export function foo() {}\n");

      const secondMaps = maps(
        {
          "a.js": node(
            "a.js",
            aPath,
            { exports: { foo: { file: "a.js", line: 1 } } },
          ),
          "b.js": node(
            "b.js",
            bPath,
            {
              out: [
                { to: "c.js", kind: "import", specifiers: ["foo"], line: 1 },
              ],
            },
          ),
          "c.js": node(
            "c.js",
            cPath,
            { exports: { foo: { file: "c.js", line: 1 } } },
          ),
        },
        {
          factsMap: {
            "a.js": firstMaps.factsMap["a.js"]!,
            "b.js": {
              facts: [
                {
                  role: "call",
                  name: "foo",
                  symbol: "b.js///foo/call",
                  line: 2,
                  origin: { file: "c.js", symbol: "c.js///foo/function" },
                },
              ],
            },
            "c.js": {
              facts: [
                {
                  role: "decl",
                  name: "foo",
                  symbol: "c.js///foo/function",
                  line: 1,
                  declKind: "function",
                  signature: "function foo()",
                  span_start: 0,
                  span_end: 16,
                },
              ],
            },
          },
          gitMap: {
            commits: {
              aaa111: gitA.commits.aaa111!,
              bbb222: { author: "b", at: "t1", message: "GRAPH-2 move" },
            },
            blame: {
              "a.js": [{ start: 1, end: 1, sha: "bbb222" }],
              "b.js": [{ start: 1, end: 2, sha: "bbb222" }],
              "c.js": [{ start: 1, end: 1, sha: "bbb222" }],
            },
            decl_lines: {
              "a.js///foo/function": gitA.decl_lines["a.js///foo/function"]!,
              "c.js///foo/function": {
                file: "c.js",
                symbol: "c.js///foo/function",
                line_start: 1,
                line_end: 1,
              },
            },
            sha_points: {
              bbb222: [
                { file: "a.js", symbol: "a.js///foo/function" },
                { file: "c.js", symbol: "c.js///foo/function" },
              ],
            },
          },
          issueMap: {
            issues: {
              "GRAPH-1": {
                id: "GRAPH-1",
                title: "first",
                status: "from-commit",
                url: "",
              },
              "GRAPH-2": {
                id: "GRAPH-2",
                title: "move",
                status: "from-commit",
                url: "",
              },
            },
            commit_issue: { bbb222: ["GRAPH-2"] },
          },
          chunkMap: {
            chunks: [
              firstMaps.chunkMap.chunks[0]!,
              {
                file: "c.js",
                symbol: "c.js///foo/function",
                line: 1,
                span_start: 0,
                span_end: 16,
                text: "function foo()",
                embedding: vec768([0, 1]),
              },
            ],
          },
        },
      );

      const storedOut = readOutgoingEdges(db, "app");

      const edgeDirty = Object.keys(secondMaps.fileMap).filter((id) =>
        outEdgesChanged(storedOut[id], secondMaps.fileMap[id]?.out ?? []),
      );

      const plan = planRepoWrite({
        prev,
        maps: secondMaps,
        edgeDirty,
        blameDirty: ["a.js"],
      });

      assert.ok(plan);
      assert.ok(!plan.files.includes("a.js"));
      assert.ok(plan.files.includes("b.js"));
      assert.ok(plan.files.includes("c.js"));
      assert.deepEqual(plan.blame, ["a.js", "b.js", "c.js"]);

      writeRepo(
        db,
        "app",
        secondMaps,
        { root: dir, at: "t2" },
        plan,
      );

      const factA2 = db
        .prepare("SELECT id FROM fact WHERE repo = ? AND file = ? ORDER BY id")
        .all("app", "a.js") as { id: number }[];

      const chunkA2 = db
        .prepare(
          "SELECT id, text FROM chunk WHERE repo = ? AND file = ? ORDER BY id",
        )
        .all("app", "a.js") as { id: number; text: string }[];

      assert.deepEqual(
        factA2.map((r) => r.id),
        factA.map((r) => r.id),
      );

      assert.deepEqual(
        chunkA2.map((r) => r.id),
        chunkA.map((r) => r.id),
      );

      assert.equal(chunkA2[0]?.text, chunkA[0]?.text);

      const snap = readRepo(db, "app");

      assert.deepEqual(snap?.fileMap["b.js"]?.out, [
        { to: "c.js", kind: "import", specifiers: ["foo"], line: 1 },
      ]);

      assert.equal(snap?.fileMap["a.js"]?.in.length, 0);

      assert.deepEqual(snap?.gitMap.blame["a.js"], [
        { start: 1, end: 1, sha: "bbb222" },
      ]);

      assert.ok(snap?.gitMap.commits.bbb222);
      assert.equal("aaa111" in (snap?.gitMap.commits ?? {}), false);

      assert.deepEqual(snap?.gitMap.sha_points.bbb222, [
        { file: "a.js", symbol: "a.js///foo/function" },
        { file: "c.js", symbol: "c.js///foo/function" },
      ]);
    });
  });

  it("same content_hash without chunk_vec stays clean; writeChunkVectors refills vec", () => {
    withDb((file, db) => {
      const dir = path.dirname(file);
      const aPath = path.join(dir, "a.js");
      const body = Buffer.from("export function foo() {}\n");
      fs.writeFileSync(aPath, body);
      const embedding = vec768([3, 1, 4]);

      const chunkMaps = maps(
        {
          "a.js": node(
            "a.js",
            aPath,
            { exports: { foo: { file: "a.js", line: 1 } } },
          ),
        },
        {
          chunkMap: {
            chunks: [
              {
                file: "a.js",
                symbol: "a.js///foo/function",
                line: 1,
                span_start: 0,
                span_end: 16,
                text: "function foo()",
                embedding,
              },
            ],
          },
        },
      );

      writeRepo(
        db,
        "app",
        chunkMaps,
        { root: dir, at: "t1" },
      );

      assert.deepEqual(
        readRepo(db, "app")?.chunkMap.chunks[0]?.embedding,
        embedding,
      );

      db.prepare("DELETE FROM chunk_vec").run();
      const prev = readStoredRepoState(db, "app");
      assert.ok(prev);
      assert.ok(prev.files["a.js"]?.contentHash);

      const chunkId = (
        db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ?")
          .get("app", "a.js") as {
          id: number;
        }
      ).id;

      const plan = planRepoWrite({
        prev,
        maps: chunkMaps,
      });

      assert.ok(plan);
      assert.equal(plan.files.includes("a.js"), false);

      writeChunkVectors(
        db,
        "app",
        chunkMaps.chunkMap.chunks,
      );

      const idAfter = (
        db
          .prepare("SELECT id FROM chunk WHERE repo = ? AND file = ?")
          .get("app", "a.js") as {
          id: number;
        }
      ).id;

      assert.equal(idAfter, chunkId);
      const vecRows = db.prepare("SELECT chunk_id FROM chunk_vec").all();
      assert.equal(vecRows.length, 1);

      assert.deepEqual(
        readRepo(db, "app")?.chunkMap.chunks[0]?.embedding,
        embedding,
      );
    });
  });

  it("stores size and mtime_ns and skips hash when the pair matches", () => {
    withDb((file, db) => {
      const dir = path.dirname(file);
      const aPath = path.join(dir, "a.js");
      fs.writeFileSync(aPath, "export function foo() {}\n");
      const body = maps({ "a.js": node("a.js", aPath) });

      writeRepo(
        db,
        "app",
        body,
        { root: dir, at: "t1" },
      );

      const row = db
        .prepare(
          "SELECT content_hash, size, mtime_ns FROM file WHERE repo = ? AND id = ?",
        )
        .get("app", "a.js") as {
        content_hash: string | null;
        size: number | null;
        mtime_ns: string | null;
      };

      assert.equal(
        row.content_hash,
        createHash("sha256").update(fs.readFileSync(aPath)).digest("hex"),
      );

      assert.equal(typeof row.size, "number");
      assert.ok(row.mtime_ns);
      const prev = readStoredRepoState(db, "app");
      const plan = planRepoWrite({ prev, maps: body });
      assert.ok(plan);
      assert.equal(plan.files.includes("a.js"), false);

      const hashAfter = db
        .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
        .get("app", "a.js") as { content_hash: string | null };

      assert.equal(hashAfter.content_hash, row.content_hash);
    });
  });

  it("reads filtered facts and declarations with small and large exclusion sets", () => {
    withDb((file, db) => {
      const dir = path.dirname(file);
      const aPath = path.join(dir, "a.js");
      const bPath = path.join(dir, "b.js");
      fs.writeFileSync(aPath, "export function foo() {}\n");
      fs.writeFileSync(bPath, "foo();\n");

      writeRepo(
        db,
        "app",
        maps(
          {
            "a.js": node("a.js", aPath),
            "b.js": node("b.js", bPath),
          },
          {
            factsMap: {
              "a.js": {
                facts: [
                  {
                    role: "decl",
                    name: "foo",
                    symbol: "a.js///foo/function",
                    line: 1,
                  },
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js///foo/call",
                    line: 1,
                  },
                ],
              },
              "b.js": {
                facts: [
                  {
                    role: "call",
                    name: "foo",
                    symbol: "b.js///foo/call",
                    line: 1,
                  },
                ],
              },
            },
          },
        ),
        { root: dir, at: "t1" },
      );

      const small = readFactsMap(
        db,
        "app",
        { skipFiles: ["b.js"] },
      );

      assert.ok(small["a.js"]);
      assert.equal(small["b.js"], undefined);

      const many = [
        "b.js",
        ...Array.from({ length: 500 }, (_, i) => `gone-${i}.js`),
      ];

      const joined = readFactsMap(
        db,
        "app",
        { skipFiles: many },
      );

      assert.ok(joined["a.js"]);
      assert.equal(joined["b.js"], undefined);

      assert.equal(small["a.js"]!.facts.length, 2);

      for (const skipFiles of [[], ["b.js"], many]) {
        const declarations = readFactsMap(
          db,
          "app",
          { skipFiles, declarationsOnly: true },
        );

        assert.deepEqual(Object.keys(declarations), ["a.js"]);
        assert.equal(declarations["a.js"]!.facts.length, 1);
        assert.equal(declarations["a.js"]!.facts[0]!.role, "decl");
        assert.equal(declarations["a.js"]!.facts[0]!.name, "foo");
      }
    });
  });
});

describe("repository membership", () => {
  it("clears references and caches, rejects an empty selection and publishes only removals", () => {
    withDb((file, db) => {
      const root = path.dirname(file);
      const source = path.join(root, "a.js");
      fs.writeFileSync(source, "foo();\n");

      writeRepo(
        db,
        "ui",
        maps({}),
        { root, at: "initial" },
      );

      writeRepo(
        db,
        "app",
        maps(
          {
            "a.js": node(
              "a.js",
              source,
              {
                out: [
                  {
                    to: "a.js",
                    repo: "ui",
                    kind: "import",
                    specifiers: ["foo"],
                  },
                ],
              },
            ),
          },
          {
            factsMap: {
              "a.js": {
                facts: [
                  {
                    role: "call",
                    name: "foo",
                    symbol: "a.js///foo/call",
                    line: 1,
                    origin: {
                      file: "a.js",
                      symbol: "a.js///foo/function",
                      repo: "ui",
                    },
                    likely: "imported",
                  },
                ],
              },
            },
          },
        ),
        { root, at: "initial" },
      );

      assert.ok(readRepo(db, "ui"));
      assert.equal(readRepo(db, "app")?.fileMap["a.js"]?.out.length, 1);
      const before = readPublication(db);

      assert.throws(() => removeUnselectedRepos(db, []), /at least one/);
      assert.equal(readPublication(db), before);
      assert.deepEqual(removeUnselectedRepos(db, ["app"]), ["ui"]);
      assert.equal(readRepo(db, "ui"), undefined);
      const retained = readRepo(db, "app");
      assert.deepEqual(retained?.fileMap["a.js"]?.out, []);
      assert.equal(retained?.factsMap["a.js"]?.facts[0]?.origin, undefined);
      assert.equal(retained?.factsMap["a.js"]?.facts[0]?.likely, undefined);
      const after = readPublication(db);
      assert.notEqual(after, before);
      assert.deepEqual(removeUnselectedRepos(db, ["app"]), []);
      assert.equal(readPublication(db), after);
    });
  });
});

describe("close", () => {
  it("close during an open transaction rolls the insert back", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "index-sqlite-"));
    const file = path.join(dir, "index.sqlite");
    const db = openIndex(file);
    db.exec("BEGIN");

    db.prepare(
      "INSERT INTO repo (name, root, pkg, at, head_sha) VALUES (?, ?, ?, ?, ?)",
    ).run(
      "app",
      dir,
      null,
      "t",
      null,
    );

    db.close();
    const again = openIndex(file);

    try {
      const row = again
        .prepare("SELECT name FROM repo WHERE name = ?")
        .get("app");

      assert.equal(row, undefined);
    }

    finally {
      again.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
