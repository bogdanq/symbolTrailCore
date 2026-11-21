/** Отдельный процесс и копия исходников без sqlite-vec в node_modules. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

// @ts-ignore — тест исполняется как ESM через tsx.
const moduleFile = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(moduleFile), "../..");

const loader = path.join(root, "node_modules/tsx/dist/loader.mjs");

function withFixture(run: (directory: string) => void): void {
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "optional-sqlite-vec-")),
  );

  fs.mkdirSync(path.join(directory, "node_modules"));

  fs.writeFileSync(path.join(directory, "package.json"), '{"type":"module"}');

  fs.cpSync(
    path.join(root, "src"),
    path.join(directory, "src"),
    {
      recursive: true,
      filter: (file) =>
        !file.endsWith(".test.ts") && path.basename(file) !== "README.md",
    },
  );

  for (const name of fs.readdirSync(path.join(root, "node_modules"))) {
    if (name.startsWith(".") || name.startsWith("sqlite-vec")) continue;

    fs.symlinkSync(
      path.join(
        root,
        "node_modules",
        name,
      ),
      path.join(
        directory,
        "node_modules",
        name,
      ),
      "dir",
    );
  }

  try {
    run(directory);
  }

  finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function runScript(directory: string, source: string): string {
  const script = path.join(directory, "check.mjs");
  fs.writeFileSync(script, source);

  const result = spawnSync(
    process.execPath,
    ["--import", loader, script],
    {
      cwd: directory,
      encoding: "utf8",
      timeout: 30000,
    },
  );

  assert.equal(
    result.status,
    0,
    result.stderr || result.error?.message || "child process failed",
  );

  return result.stderr;
}

const imports = `
import assert from "node:assert/strict";
import {
  openIndex, openIndexRead, writeRepo, readRepo, writeChunkVectors,
  readSimilarChunks, countVectorChunksInRepos, hasVectorSearch, readPublication,
} from "./src/sqlite/store.ts";
import { rankChunksSql } from "./src/mcp-graph/chunk-search.ts";
const vector = Array.from({ length: 768 }, (_, i) => i === 0 ? 1 : 0);
function maps(text, embedding) {
  return {
    fileMap: {
      "a.js": { id: "a.js", absPath: "/fixture/a.js", out: [], in: [], exports: {} },
    },
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [{
      file: "a.js", line: 1, span_start: 0, span_end: text.length, text,
      ...(embedding ? { embedding } : {}),
    }] },
  };
}
const meta = { root: "/fixture", at: "test" };
`;

describe("optional sqlite-vec", () => {
  it("creates, rewrites and reads an index without the package and has no lexical search fallback", () => {
    withFixture((directory) => {
      const stderr = runScript(
        directory,
        imports +
          `
        const db = openIndex("index.sqlite");
        assert.equal(hasVectorSearch(db), false);
        writeRepo(db, "app", maps("old text", vector), meta);
        writeRepo(db, "app", maps("searchable updated text"), meta);
        writeChunkVectors(db, "app", maps("searchable updated text", vector).chunkMap.chunks);
        assert.equal(readRepo(db, "app").chunkMap.chunks[0].text, "searchable updated text");
        const allow = [{ repo: "app", file: "a.js" }];
        assert.equal(countVectorChunksInRepos(db, ["app"]), 0);
        assert.deepEqual(await rankChunksSql(db, {
          phrase: "searchable", allow, includeTest: false,
        }), []);
        assert.deepEqual(readSimilarChunks(db, {
          repo: "app", selfFile: "a.js", exclude: [], includeTest: false,
        }), []);
        db.close();
        const reader = openIndexRead("index.sqlite");
        assert.equal(readRepo(reader, "app").chunkMap.chunks[0].text, "searchable updated text");
        reader.close();
      `,
      );

      assert.match(stderr, /sqlite-vec/);
    });
  });

  it("restores vectors after installing the missing package", () => {
    withFixture((directory) => {
      runScript(
        directory,
        imports +
          `
        const db = openIndex("index.sqlite");
        writeRepo(db, "app", maps("saved vector", vector), meta);
        db.close();
      `,
      );

      fs.symlinkSync(
        path.join(root, "node_modules/sqlite-vec"),
        path.join(directory, "node_modules/sqlite-vec"),
        "dir",
      );

      runScript(
        directory,
        imports +
          `
        const reader = openIndexRead("index.sqlite");
        assert.equal(readRepo(reader, "app").chunkMap.chunks[0].embedding, undefined);
        const publication = readPublication(reader);
        reader.close();
        const db = openIndex("index.sqlite");
        assert.equal(hasVectorSearch(db), true);
        assert.notEqual(readPublication(db), publication);
        assert.deepEqual(readRepo(db, "app").chunkMap.chunks[0].embedding, vector);
        db.close();
      `,
      );
    });
  });

  it("updates an existing vector index without the package and preserves other repos", () => {
    withFixture((directory) => {
      const module = path.join(directory, "node_modules/sqlite-vec");

      fs.symlinkSync(
        path.join(root, "node_modules/sqlite-vec"),
        module,
        "dir",
      );

      runScript(
        directory,
        imports +
          `
        const db = openIndex("index.sqlite");
        writeRepo(db, "keep", maps("unchanged", vector), meta);
        writeRepo(db, "app", maps("outdated", vector), meta);
        db.close();
      `,
      );

      fs.unlinkSync(module);

      runScript(
        directory,
        imports +
          `
        const reader = openIndexRead("index.sqlite");
        assert.equal(reader.prepare("SELECT text FROM chunk WHERE repo = ?").get("app").text, "outdated");
        reader.close();
        const db = openIndex("index.sqlite");
        writeRepo(db, "app", maps("replacement without vector"), meta);
        assert.equal(readRepo(db, "app").chunkMap.chunks[0].text, "replacement without vector");
        db.close();
      `,
      );

      fs.symlinkSync(
        path.join(root, "node_modules/sqlite-vec"),
        module,
        "dir",
      );

      runScript(
        directory,
        imports +
          `
        const db = openIndex("index.sqlite");
        assert.equal(hasVectorSearch(db), true);
        assert.equal(readRepo(db, "app").chunkMap.chunks[0].embedding, undefined);
        assert.deepEqual(readRepo(db, "keep").chunkMap.chunks[0].embedding, vector);
        db.close();
      `,
      );
    });
  });

  it("continues when the platform package is absent", () => {
    withFixture((directory) => {
      fs.cpSync(
        path.join(root, "node_modules/sqlite-vec"),
        path.join(directory, "node_modules/sqlite-vec"),
        {
          recursive: true,
          filter: (file) => path.basename(file) !== "README.md",
        },
      );

      const stderr = runScript(
        directory,
        imports +
          `
        const db = openIndex("index.sqlite");
        assert.equal(hasVectorSearch(db), false);
        writeRepo(db, "app", maps("plain index"), meta);
        assert.equal(readRepo(db, "app").chunkMap.chunks.length, 1);
        db.close();
      `,
      );

      assert.match(stderr, /sqlite-vec/);
    });
  });

  it("indexes through the CLI with --vectors when sqlite-vec is absent", () => {
    withFixture((directory) => {
      const app = path.join(directory, "app");
      fs.mkdirSync(app);

      fs.writeFileSync(
        path.join(app, "a.js"),
        "export function foo() { return 1; }\n",
      );

      const result = spawnSync(
        process.execPath,
        [
          "--import",
          loader,
          path.join(directory, "src/index.ts"),
          app,
          "--vectors",
        ],
        { cwd: directory, encoding: "utf8", timeout: 30000 },
      );

      assert.equal(
        result.status,
        0,
        result.stderr || result.error?.message || "CLI failed",
      );

      assert.match(result.stderr, /sqlite-vec/);

      runScript(
        directory,
        imports +
          `
        const db = openIndexRead(".SymbolTrail/db/app/index.sqlite");
        assert.equal(hasVectorSearch(db), false);
        const repo = readRepo(db, "app");
        assert.ok(repo.fileMap["a.js"]);
        assert.ok(repo.factsMap["a.js"].facts.some(f => f.name === "foo"));
        db.close();
      `,
      );
    });
  });
});
