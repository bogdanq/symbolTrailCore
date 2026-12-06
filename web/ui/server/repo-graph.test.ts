import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, mock } from "node:test";
import {
  buildFactsMap,
  type Fact,
} from "../../../src/code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../src/code-index/lang/index.ts";
import { withFixture } from "../../../src/test/pipeline.ts";
import {
  openIndex,
  openIndexRead,
  publishIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { readGraphJson } from "./graph.ts";
import { readGraph } from "./test/graph.ts";
import { readFiles } from "./files.ts";
import { readChain } from "./chain.ts";
import { canvasGraph } from "../src/pages/repo/utils/repo-view.ts";

function mapsFor(files: string[]): RepoMaps {
  return {
    fileMap: Object.fromEntries(
      files.map((id) => [
        id,
        {
          id,
          absPath: `/app/${id}`,
          in: [],
          out: [],
          exports: {},
        },
      ]),
    ),
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

it("keeps declaration kinds and call, ref and parent edges in repository and folder maps", () => {
  const file = "src/feature/sample.ts";

  const code = [
    "const a = () => {}; const res = a(); const f = res;",
    "class Box { get() { return f; } }",
  ].join("\n");

  withFixture({ [file]: code }, (root) => {
    const { fileMap, context } = buildFileGraph(
      root,
      createJavascriptPack(root),
    );

    const factsMap = buildFactsMap(fileMap, { context });
    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        { ...mapsFor([file]), fileMap, factsMap },
        {
          root,
          at: "test",
          configuration: {},
        },
      );

      for (const prefix of ["", "src/feature"]) {
        const graph = readGraph(
          db,
          new URLSearchParams({ kind: "repo-map", repo: "app", prefix }),
        );

        const byId = new Map(graph.nodes.map((node) => [node.id, node]));

        assert.deepEqual(
          graph.nodes.map((node) => [node.label, node.declKind]),
          [
            ["res", "variable"],
            ["a", "function"],
            ["f", "variable"],
            ["get", "method"],
            ["Box", "class"],
          ],
        );

        assert.deepEqual(
          graph.edges.map((edge) => [
            byId.get(edge.from)?.label,
            byId.get(edge.to)?.label,
            edge.kind,
            edge.site?.line,
          ]),
          [
            ["res", "a", "call", 1],
            ["f", "res", "ref", 1],
            ["get", "f", "ref", 2],
            ["Box", "get", "parent", undefined],
          ],
        );
      }
    }

    finally {
      db.close();
    }
  });
});

function fixture(): RepoMaps {
  const maps = mapsFor([
    "outside/a.ts",
    "outside/test.ts",
    "src/feature/b.ts",
    "src/feature/c.ts",
  ]);

  maps.fileMap["outside/test.ts"].tag = "test";

  maps.fileMap["outside/a.ts"].exports.b = {
    file: "src/feature/b.ts",
    line: 1,
  };

  maps.fileMap["src/feature/b.ts"].out.push({
    to: "src/feature/b.ts",
    repo: "other",
    kind: "import",
    specifiers: [],
  });

  for (const [file, symbol] of [
    ["src/feature/b.ts", "b"],
    ["src/feature/c.ts", "c"],
  ]) {
    maps.factsMap[file] = {
      facts: [{ role: "decl", name: symbol, symbol, line: 1 }],
    };
  }

  const call: Fact = {
    role: "call",
    name: "b",
    symbol: "incoming",
    line: 2,
    origin: { file: "src/feature/b.ts", symbol: "b" },
  };

  maps.factsMap["outside/a.ts"] = {
    facts: [call, { ...call, role: "ref", line: 3 }],
  };

  maps.factsMap["outside/test.ts"] = {
    facts: [{ ...call, symbol: "test-call" }],
  };

  maps.factsMap["src/feature/b.ts"].facts.push({
    ...call,
    symbol: "local-call",
    name: "c",
    origin: { file: "src/feature/c.ts", symbol: "c" },
  });

  return maps;
}

it("reads a scoped map without snippets and preserves incoming doors and neighbors", () => {
  const db = openIndex(":memory:");
  const meta = { root: "/app", at: "test", configuration: {} };

  try {
    writeRepo(
      db,
      "app",
      fixture(),
      meta,
    );

    writeRepo(
      db,
      "other",
      mapsFor(["src/feature/b.ts"]),
      meta,
    );

    db.exec(`
      INSERT INTO decl_line (repo, file, symbol, line_start, line_end) VALUES
        ('app', 'src/feature/b.ts', 'b', 1, 5),
        ('app', 'src/feature/c.ts', 'c', 1, 5);
      INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text) VALUES
        ('app', 'src/feature/b.ts', 'b', 1, 0, 1000, 'unneeded source');
    `);

    const files = readFiles(db, true);
    const rows = readChain(db, "app");
    const statements: string[] = [];
    const prepare = db.prepare.bind(db);

    const spy = mock.method(
      db,
      "prepare",
      (sql: string) => {
        statements.push(sql);

        return prepare(sql);
      },
    );

    try {
      for (const prefix of [
        "",
        "src/feature",
        "src/feature/b.ts",
        "missing",
        "src/%",
      ]) {
        for (const hidden of [false, true]) {
          const expected = canvasGraph(
            "map",
            "app",
            prefix,
            files,
            rows,
            hidden,
          );

          statements.length = 0;

          const actual = readGraph(
            db,
            new URLSearchParams({
              kind: "repo-map",
              repo: "app",
              prefix,
              test: hidden ? "0" : "1",
            }),
          );

          assert.deepEqual(actual.nodes, expected.nodes);
          assert.deepEqual(actual.edges, expected.edges);

          assert.deepEqual(Object.keys(actual).sort(), [
            "cycles",
            "edges",
            "heat",
            "layout",
            "nodes",
            "totalEdges",
            "totalNodes",
          ]);

          assert.equal(
            statements.some((sql) => /\bJOIN chunk\b/i.test(sql)),
            false,
          );

          assert.equal(
            statements.some((sql) => /\bJOIN decl d\b/i.test(sql)),
            false,
          );

          if (prefix === "") {
            assert.equal(
              statements.some((sql) => /\bJOIN decl_line\b/i.test(sql)),
              false,
              "корневая карта читает интервалы один раз, без JOIN на каждый факт",
            );
          }
        }
      }
    }

    finally {
      spy.mock.restore();
    }
  }

  finally {
    db.close();
  }
});

it("reuses graph results across connections and invalidates them on publication", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "repo-graph-cache-"));
  const file = path.join(directory, "index.sqlite");
  const writer = openIndex(file);
  const meta = { root: "/app", at: "test", configuration: {} };
  const query = new URLSearchParams({ kind: "world-files" });

  try {
    writeRepo(
      writer,
      "app",
      mapsFor(["a.ts"]),
      meta,
    );

    const first = readGraph(writer, query);
    assert.equal(first.nodes.length, 1);
    const serialized = readGraphJson(writer, query);
    first.nodes.length = 0;
    const reader = openIndexRead(file);
    assert.strictEqual(readGraphJson(reader, query), serialized);
    const statements: string[] = [];
    const prepare = reader.prepare.bind(reader);

    const spy = mock.method(
      reader,
      "prepare",
      (sql: string) => {
        statements.push(sql);

        return prepare(sql);
      },
    );

    try {
      assert.equal(readGraph(reader, query).nodes.length, 1);

      assert.equal(
        statements.some((sql) => /FROM file\b/i.test(sql)),
        false,
      );

      writeRepo(
        writer,
        "app",
        mapsFor(["a.ts", "b.ts"]),
        meta,
      );

      statements.length = 0;
      assert.equal(readGraph(reader, query).nodes.length, 2);
      assert.notStrictEqual(readGraphJson(reader, query), serialized);

      assert.equal(
        statements.some((sql) => /FROM file\b/i.test(sql)),
        true,
      );

      assert.throws(
        () =>
          writer.transaction(() => {
            writer.exec(
              "INSERT INTO file (repo, id, abs_path) VALUES ('app', 'rolled-back.ts', '/app/rolled-back.ts')",
            );

            publishIndex(writer);
            assert.equal(readGraph(writer, query).nodes.length, 3);

            throw new Error("rollback");
          })(),
        /rollback/,
      );

      assert.equal(readGraph(reader, query).nodes.length, 2);

      for (let index = 0; index < 17; index += 1) {
        readGraph(
          reader,
          new URLSearchParams({
            kind: "world-files",
            prefix: `cached-${index}`,
          }),
        );
      }

      statements.length = 0;
      readGraph(reader, query);

      assert.equal(
        statements.some((sql) => /FROM file\b/i.test(sql)),
        true,
      );

      const now = Date.now();

      const clock = mock.method(
        Date,
        "now",
        () => now + 61_000,
      );

      try {
        statements.length = 0;
        readGraph(reader, query);

        assert.equal(
          statements.some((sql) => /FROM file\b/i.test(sql)),
          true,
        );
      }

      finally {
        clock.mock.restore();
      }
    }

    finally {
      spy.mock.restore();
      reader.close();
    }
  }

  finally {
    writer.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

for (const count of [1_000, 10_000]) {
  it(`preserves the complete map for ${count} files and scoped test filters`, () => {
    const db = openIndex(":memory:");

    const names = Array.from(
      { length: count },
      (_, index) =>
        `${index % 5 === 0 ? "outside" : "src/feature"}/${index}.ts`,
    );

    const maps = mapsFor(names);

    for (const [index, file] of names.entries()) {
      const symbol = `fn-${index}`;
      const next = (index + 1) % count;

      if (index % 7 === 0) maps.fileMap[file].tag = "test";

      maps.factsMap[file] = {
        facts: [
          { role: "decl", name: symbol, symbol, line: 1 },
          {
            role: "call",
            name: `fn-${next}`,
            symbol: `call-${index}`,
            line: 2,
            origin: { file: names[next], symbol: `fn-${next}` },
          },
          { role: "ref", name: symbol, symbol: `ref-${index}`, line: 3 },
        ],
      };

      maps.gitMap.decl_lines[symbol] = {
        file,
        symbol,
        line_start: 1,
        line_end: 4,
      };
    }

    try {
      writeRepo(
        db,
        "app",
        maps,
        { root: "/app", at: "test", configuration: {} },
      );

      const files = readFiles(db, true);
      const rows = readChain(db, "app");

      for (const prefix of ["", "src/feature"]) {
        for (const hidden of [false, true]) {
          const expected = canvasGraph(
            "map",
            "app",
            prefix,
            files,
            rows,
            hidden,
          );

          const actual = readGraph(
            db,
            new URLSearchParams({
              kind: "repo-map",
              repo: "app",
              prefix,
              test: hidden ? "0" : "1",
            }),
          );

          assert.deepEqual(actual.nodes, expected.nodes);
          assert.deepEqual(actual.edges, expected.edges);
          assert.equal(actual.totalNodes, expected.nodes.length);
          assert.equal(actual.totalEdges, expected.edges.length);
        }
      }
    }

    finally {
      db.close();
    }
  });
}

it("preserves duplicate names, enclosing ties and literal directory boundaries", () => {
  const db = openIndex(":memory:");
  const directory = "src/%_目录";
  const source = `${directory}/a.ts`;
  const target = `${directory}/b.ts`;

  const maps = mapsFor([
    "0-first.ts",
    source,
    target,
    `${directory}-sibling/a.ts`,
    "outside/caller.ts",
  ]);

  maps.fileMap["0-first.ts"].exports.target = { file: target, line: 1 };
  maps.fileMap["0-first.ts"].tag = "test";

  maps.factsMap["0-first.ts"] = {
    facts: [{ role: "decl", name: "first", symbol: "shared", line: 1 }],
  };

  maps.factsMap[source] = {
    facts: [
      { role: "decl", name: "later", symbol: "shared", line: 1 },
      { role: "decl", name: "host-z", symbol: "host-z", line: 10 },
      { role: "decl", name: "host-a", symbol: "host-a", line: 10 },
      {
        role: "call",
        name: "target",
        symbol: "target-call",
        line: 12,
        origin: { file: target, symbol: "target" },
      },
      {
        role: "call",
        name: "shared",
        symbol: "shared-call",
        line: 13,
        origin: { file: source, symbol: "shared" },
      },
      { role: "call", name: "unresolved", symbol: "unresolved", line: 14 },
    ],
  };

  maps.factsMap[target] = {
    facts: [{ role: "decl", name: "target", symbol: "target", line: 1 }],
  };

  maps.fileMap["outside/caller.ts"].tag = "test";

  maps.factsMap["outside/caller.ts"] = {
    facts: [
      {
        role: "call",
        name: "target",
        symbol: "incoming",
        line: 1,
        origin: { file: target, symbol: "target" },
      },
      {
        role: "call",
        name: "target",
        symbol: "external",
        line: 2,
        origin: { file: target, symbol: "target", repo: "other" },
      },
    ],
  };

  for (const symbol of ["shared", "host-a", "host-z"]) {
    maps.gitMap.decl_lines[symbol] = {
      file: source,
      symbol,
      line_start: symbol === "shared" ? 1 : 10,
      line_end: symbol === "shared" ? 100 : 20,
    };
  }

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "test", configuration: {} },
    );

    const files = readFiles(db, true);
    const rows = readChain(db, "app");

    for (const prefix of [
      "",
      directory,
      source,
      `${directory}-sibling`,
      "src/%",
    ]) {
      for (const hidden of [false, true]) {
        const expected = canvasGraph(
          "map",
          "app",
          prefix,
          files,
          rows,
          hidden,
        );

        const actual = readGraph(
          db,
          new URLSearchParams({
            kind: "repo-map",
            repo: "app",
            prefix,
            test: hidden ? "0" : "1",
          }),
        );

        assert.deepEqual(actual.nodes, expected.nodes);
        assert.deepEqual(actual.edges, expected.edges);
      }
    }
  }

  finally {
    db.close();
  }
});

it("caches a full graph larger than 16 MiB without rebuilding it", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "repo-large-cache-"));
  const db = openIndex(path.join(directory, "index.sqlite"));
  const prefix = "segment/".repeat(120);

  const files = Array.from(
    { length: 6_000 },
    (_, index) => `${prefix}${index}.ts`,
  );

  try {
    writeRepo(
      db,
      "app",
      mapsFor(files),
      { root: "/app", at: "test", configuration: {} },
    );

    const query = new URLSearchParams({ kind: "world-files" });
    const first = readGraph(db, query);
    const bytes = Buffer.byteLength(JSON.stringify(first));
    assert.ok(bytes > 16 * 1024 * 1024 && bytes < 32 * 1024 * 1024);
    first.nodes.length = 0;

    const prepare = db.prepare.bind(db);
    const statements: string[] = [];

    const spy = mock.method(
      db,
      "prepare",
      (sql: string) => {
        statements.push(sql);

        return prepare(sql);
      },
    );

    try {
      assert.equal(readGraph(db, query).totalNodes, files.length);
      assert.equal(readGraph(db, query).nodes.length, files.length);

      assert.equal(
        statements.some((sql) => /FROM file\b/i.test(sql)),
        false,
      );
    }

    finally {
      spy.mock.restore();
    }
  }

  finally {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
