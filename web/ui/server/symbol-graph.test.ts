import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { symbolGraph } from "../src/pages/symbol/utils/view.ts";
import { readChain } from "./chain.ts";
import { readGraph } from "./test/graph.ts";

it("preserves complete symbol graphs without reading declaration snippets", () => {
  const db = openIndex(":memory:");

  const facts: Record<string, Fact[]> = {
    "a.ts": [
      { role: "decl", name: "root", symbol: "root", line: 1 },
      { role: "decl", name: "first", symbol: "inner-first", line: 4 },
      { role: "decl", name: "second", symbol: "inner-second", line: 4 },
      {
        role: "call",
        name: "next",
        symbol: "call",
        line: 2,
        origin: { file: "chain/0.ts", symbol: "next-0" },
      },
      {
        role: "ref",
        name: "external",
        symbol: "ref",
        line: 5,
        access: "read",
        origin: { file: "remote.ts", symbol: "external", repo: "ui" },
      },
      {
        role: "ref",
        name: "write",
        symbol: "write",
        line: 8,
        access: "write",
        origin: { file: "missing.ts", symbol: "write-only" },
      },
      {
        role: "call",
        name: "empty",
        symbol: "empty",
        line: 9,
        origin: { file: "missing.ts", symbol: "" },
      },
      {
        role: "type",
        name: "type",
        symbol: "type",
        line: 10,
        origin: { file: "missing.ts", symbol: "type-only" },
      },
    ],
    "z.ts": [{ role: "decl", name: "duplicate", symbol: "root", line: 1 }],
    "unrelated.ts": Array.from({ length: 800 }, (_, line) => ({
      role: "type",
      name: "unrelated",
      symbol: `type-${line}`,
      line: line + 1,
    })),
  };

  const spans: RepoMaps["gitMap"]["decl_lines"] = {
    root: { file: "a.ts", symbol: "root", line_start: 1, line_end: 10 },
    "inner-first": {
      file: "a.ts",
      symbol: "inner-first",
      line_start: 4,
      line_end: 6,
    },
    "inner-second": {
      file: "a.ts",
      symbol: "inner-second",
      line_start: 4,
      line_end: 6,
    },
  };

  for (let index = 0; index < 8; index += 1) {
    const file = `chain/${index}.ts`;
    const symbol = `next-${index}`;

    facts[file] = [
      { role: "decl", name: symbol, symbol, line: 1 },
      {
        role: "call",
        name: "next",
        symbol: `call-${index}`,
        line: 2,
        origin: { file: `chain/${index + 1}.ts`, symbol: `next-${index + 1}` },
      },
    ];

    spans[symbol] = { file, symbol, line_start: 1, line_end: 3 };
  }

  try {
    writeRepo(
      db,
      "app",
      {
        fileMap: Object.fromEntries(
          Object.keys(facts).map((id) => [
            id,
            {
              id,
              absPath: `/app/${id}`,
              out: [],
              in: [],
              exports: {},
            },
          ]),
        ),
        factsMap: Object.fromEntries(
          Object.entries(facts).map(([id, rows]) => [id, { facts: rows }]),
        ),
        gitMap: { commits: {}, blame: {}, decl_lines: spans, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root: "/app", at: "test", configuration: {} },
    );

    db.exec(`INSERT INTO chunk (repo, file, symbol, line, span_start, span_end, text)
      VALUES ('app', 'a.ts', 'root', 1, 0, 10, 'unneeded snippet')`);

    const legacy = readChain(db, "app");
    let snippets = 0;

    db.function("read_snippet", (text: string) => {
      snippets += 1;

      return text;
    });

    db.exec(`CREATE TEMP VIEW chunk AS SELECT repo, file, symbol,
      read_snippet(text) AS text FROM main.chunk`);

    for (const symbol of [
      "root",
      "inner-first",
      "external",
      "next-4",
      "missing",
    ]) {
      const expected = symbolGraph(
        "app",
        legacy,
        symbol,
      );

      const actual = readGraph(
        db,
        new URLSearchParams({ kind: "symbol", repo: "app", symbol }),
      );

      assert.deepEqual(actual.nodes, expected.nodes);
      assert.deepEqual(actual.edges, expected.edges);
      assert.deepEqual(Reflect.get(actual, "chain"), expected.chain);
    }

    assert.equal(snippets, 0);
  }

  finally {
    db.close();
  }
});
