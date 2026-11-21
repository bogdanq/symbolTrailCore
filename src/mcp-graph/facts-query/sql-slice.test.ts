/** Live SQL-срез: tool query без полного readRepo (только скелет file + SQL accessors). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { callersCard } from "./card/index.ts";
import { mapCard } from "./card/map/index.ts";
import { graphQuery } from "./graph/index.ts";
import { searchQuery } from "./search/query.ts";
import { graphFromMaps, indexFromMaps } from "../load.ts";
import {
  readFileSkeleton,
  readLibs,
  readRepoMeta,
} from "../../sqlite/store.ts";
import type { Node } from "../../code-index/file-graph/types";
import {
  openIndex,
  openIndexRead,
  readRepo,
  writeRepo,
  type RepoMaps,
} from "../../sqlite/store.ts";

function node(id: string, absPath: string, extra: Partial<Node> = {}): Node {
  return {
    id,
    absPath,
    out: extra.out ?? [],
    in: extra.in ?? [],
    exports: extra.exports ?? {},
    ...(extra.tag ? { tag: extra.tag } : {}),
  };
}

describe("MCP SQL slice (no full readRepo)", () => {
  it("graph usedBy via fact_origin matches map path; factsMap stays empty", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-sql-slice-"));
    const dbPath = path.join(dir, "index.sqlite");

    const maps: RepoMaps = {
      fileMap: {
        "a.js": node(
          "a.js",
          "/app/a.js",
          {
            exports: { foo: { file: "a.js", line: 1 } },
            in: [
              { from: "b.js", kind: "import", specifiers: ["foo"], line: 1 },
            ],
          },
        ),
        "b.js": node(
          "b.js",
          "/app/b.js",
          {
            out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
          },
        ),
      },
      factsMap: {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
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
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const writeDb = openIndex(dbPath);

    try {
      writeRepo(
        writeDb,
        "app",
        maps,
        { root: "/app", at: "t" },
      );
    }

    finally {
      writeDb.close();
    }

    const mapGraph = graphFromMaps(
      maps.fileMap,
      maps.factsMap,
      {
        root: "/app",
        at: "t",
      },
    );

    const mapEnv = graphQuery(mapGraph, { file: "a.js", symbol: "foo" });

    const db = openIndexRead(dbPath);

    try {
      const meta = readRepoMeta(db, "app");
      assert.ok(meta);
      const fileMap = readFileSkeleton(db, "app");
      const libs = readLibs(db, "app");

      const sqlGraph = graphFromMaps(
        fileMap,
        {},
        { root: meta.root, at: meta.at },
        {
          ...(libs.length ? { libs } : {}),
        },
      );

      sqlGraph.sql = { db, repo: "app" };

      const index = indexFromMaps([sqlGraph], {
        root: dir,
        roots: [{ name: "app", path: "/app" }],
      });

      index.dbPath = dbPath;
      index.db = db;

      assert.deepEqual(Object.keys(sqlGraph.factsMap), []);
      assert.equal(sqlGraph.gitMap, undefined);
      assert.equal(sqlGraph.chunkMap, undefined);

      const sqlEnv = graphQuery(index, { file: "a.js", symbol: "foo" });
      assert.equal(sqlEnv.of?.name, "foo");
      assert.equal(sqlEnv.of?.symbol, "a.js///foo/function");
      assert.equal(sqlEnv.count, mapEnv.count);

      assert.deepEqual(
        sqlEnv.sites.map((s) => ({
          file: s.file,
          role: s.role,
          name: s.name,
          line: s.line,
        })),
        mapEnv.sites.map((s) => ({
          file: s.file,
          role: s.role,
          name: s.name,
          line: s.line,
        })),
      );

      const searchEnv = searchQuery(index, { name: "foo" });

      assert.ok(
        searchEnv.hits.some((h) => h.role === "decl" && h.file === "a.js"),
      );

      assert.ok(
        searchEnv.hits.some((h) => h.role === "call" && h.file === "b.js"),
      );

      assert.ok(
        searchEnv.hits.some((h) => h.role === "import" && h.file === "b.js"),
      );

      // полный readRepo не нужен для ответа; срез file+fact индексов достаточен
      const full = readRepo(db, "app");
      assert.ok(full);
      assert.ok(Object.keys(full.factsMap).length >= 2);
      assert.deepEqual(Object.keys(sqlGraph.factsMap), []);
    }

    finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("single-repo SQL graph sites get a snippet and no repo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-sql-snippet-"));
    const dbPath = path.join(dir, "index.sqlite");
    const aPath = path.join(dir, "a.js");
    const bPath = path.join(dir, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');

    const maps: RepoMaps = {
      fileMap: {
        "a.js": node(
          "a.js",
          aPath,
          {
            exports: { foo: { file: "a.js", line: 1 } },
            in: [
              { from: "b.js", kind: "import", specifiers: ["foo"], line: 1 },
            ],
          },
        ),
        "b.js": node(
          "b.js",
          bPath,
          {
            out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
          },
        ),
      },
      factsMap: {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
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
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const writeDb = openIndex(dbPath);

    try {
      writeRepo(
        writeDb,
        "app",
        maps,
        { root: dir, at: "t" },
      );
    }

    finally {
      writeDb.close();
    }

    const db = openIndexRead(dbPath);

    try {
      const meta = readRepoMeta(db, "app");
      assert.ok(meta);

      const sqlGraph = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        {
          root: meta.root,
          at: meta.at,
        },
      );

      sqlGraph.sql = { db, repo: "app" };

      const index = indexFromMaps([sqlGraph], {
        root: dir,
        roots: [{ name: "app", path: dir }],
      });

      index.dbPath = dbPath;
      index.db = db;

      const env = graphQuery(index, {
        file: "a.js",
        symbol: "foo",
        include: ["snippet"],
      });

      const call = env.sites.find((s) => s.role === "call");

      const imported = env.sites.find((s) => s.role === "import");

      assert.equal(call?.snippet, "foo();");
      assert.equal(call?.repo, undefined);
      assert.ok(imported);
      assert.equal(imported?.repo, undefined);
      assert.ok(env.sites.every((s) => s.repo === undefined && s.snippet));

      const hits = searchQuery(index, { name: "foo", include: ["snippet"] });

      const decl = hits.hits.find((h) => h.role === "decl");

      assert.equal(decl?.snippet, "export function foo() {");
      assert.ok(hits.hits.every((h) => h.repo === undefined));
    }

    finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("repo of the single snapshot selects it and the card stays unnamed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-sql-repo-"));
    const dbPath = path.join(dir, "index.sqlite");
    const aPath = path.join(dir, "a.js");
    const bPath = path.join(dir, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');

    const maps: RepoMaps = {
      fileMap: {
        "a.js": node(
          "a.js",
          aPath,
          {
            exports: { foo: { file: "a.js", line: 1 } },
            in: [
              { from: "b.js", kind: "import", specifiers: ["foo"], line: 1 },
            ],
          },
        ),
        "b.js": node(
          "b.js",
          bPath,
          {
            out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
          },
        ),
      },
      factsMap: {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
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
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const writeDb = openIndex(dbPath);

    try {
      writeRepo(
        writeDb,
        "app",
        maps,
        { root: dir, at: "t" },
      );
    }

    finally {
      writeDb.close();
    }

    const db = openIndexRead(dbPath);

    try {
      const meta = readRepoMeta(db, "app");
      assert.ok(meta);

      const sqlGraph = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        {
          root: meta.root,
          at: meta.at,
        },
      );

      sqlGraph.sql = { db, repo: "app" };
      assert.equal(sqlGraph.repo, undefined);

      const index = indexFromMaps([sqlGraph], {
        root: dir,
        roots: [{ name: "app", path: dir }],
      });

      index.dbPath = dbPath;
      index.db = db;

      const named = graphQuery(index, {
        file: "a.js",
        symbol: "foo",
        repo: "app",
      });

      assert.equal(named.error, undefined);
      assert.equal(named.of?.name, "foo");
      assert.equal(named.of?.repo, undefined);
      assert.ok(named.sites.every((s) => s.repo === undefined));

      const missing = graphQuery(index, {
        file: "a.js",
        symbol: "foo",
        repo: "other",
      });

      assert.equal(missing.error, "Репо не найден: other");

      const card = callersCard(index, {
        file: "a.js",
        symbol: "foo",
        repo: "app",
      });

      assert.equal(card.includes("Репо не найден"), false);
      assert.equal(card.includes("repo app"), false);
      assert.ok(card.startsWith("foo "), card);

      const area = await mapCard(index, { prefix: "a.js", repo: "app" });
      assert.ok(area.includes("doors"), area);
      assert.ok(area.includes("foo"), area);
    }

    finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
