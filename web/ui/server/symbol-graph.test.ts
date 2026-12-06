import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import { buildFactsMap } from "../../../src/code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../src/code-index/lang/index.ts";
import { withFixture } from "../../../src/test/pipeline.ts";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { symbolGraph } from "../src/pages/symbol/utils/view.ts";
import { nodeId } from "../src/shared/utils/node-id.ts";
import { readChain } from "./chain.ts";
import { readNode } from "./node.ts";
import { parsePageQuery } from "./page.ts";
import { readPlaces } from "./symbol-places.ts";
import { readGraph } from "./test/graph.ts";

it("returns directed symbol edges from SQLite, with parents and precise same-line sites", () => {
  const file = "sample.ts";

  const code = [
    "const a = () => {}; const res = a(); const f = res;",
    "class Box { get() {} }",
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
        {
          fileMap,
          factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "test" },
      );

      const graphOf = (name: string) => {
        const decl = factsMap[file].facts.find(
          (fact) => fact.role === "decl" && fact.name === name,
        );

        assert.ok(decl);

        return readGraph(
          db,
          new URLSearchParams({
            kind: "symbol",
            repo: "app",
            file,
            symbol: decl.symbol,
          }),
        );
      };

      const a = graphOf("a");
      const names = new Map(a.nodes.map((node) => [node.id, node.label]));

      assert.deepEqual(
        a.nodes.map((node) => [node.label, node.declKind]),
        [
          ["a", "function"],
          ["res", "variable"],
          ["f", "variable"],
        ],
      );

      assert.deepEqual(
        a.edges.map((edge) => ({
          ...edge,
          from: names.get(edge.from),
          to: names.get(edge.to),
        })),
        [
          { from: "res", to: "a", kind: "call", site: { name: "a", line: 1 } },
          { from: "f", to: "res", kind: "ref", site: { name: "res", line: 1 } },
        ],
      );

      const get = graphOf("get");

      assert.deepEqual(
        get.edges.map((edge) => [
          get.nodes.find((node) => node.id === edge.from)?.label,
          get.nodes.find((node) => node.id === edge.to)?.label,
          edge.kind,
        ]),
        [["Box", "get", "parent"]],
      );
    }

    finally {
      db.close();
    }
  });
});

it("shows uses through the exact type field on an object property's graph and card", () => {
  const file = "entry.ts";

  const code = `type Style = { raised: () => boolean; width: number };
type OtherStyle = { raised: () => boolean };
const style = { raised:
  () => true, width: 10 } satisfies Style; const other = { raised() { return false; } } satisfies OtherStyle;
const raised = () => true;
function direct() { style.raised(); }
function render(input: Style, neighbor: OtherStyle) { const label = "🎨"; neighbor.raised(); input.raised(); input.raised(); return input.width; }
function renderOther(input: OtherStyle) { input.raised(); }
`;

  withFixture({ [file]: code }, (root) => {
    const { fileMap, context } = buildFileGraph(
      root,
      createJavascriptPack(root),
    );

    const factsMap = buildFactsMap(fileMap, { context });
    const db = openIndex(":memory:");
    const repo = "app";

    try {
      writeRepo(
        db,
        repo,
        {
          fileMap,
          factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "test" },
      );

      const decl = (name: string, line: number, kind?: Fact["declKind"]) => {
        const fact = factsMap[file].facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === name &&
            fact.line === line &&
            (kind === undefined || kind === fact.declKind),
        );

        assert.ok(fact, `${name}:${line}`);

        return fact.symbol;
      };

      const symbol = decl(
        "raised",
        4,
        "function",
      );

      const field = decl("raised", 1);

      const graph = readGraph(
        db,
        new URLSearchParams({ kind: "symbol", repo, file, symbol }),
      );

      for (const [from, to, kind] of [
        [decl("direct", 6), symbol, "call"],
        [symbol, field, "type"],
        [decl("render", 7), field, "call"],
      ]) {
        assert.ok(
          graph.edges.some(
            (edge) =>
              edge.from === nodeId(repo, from) &&
              edge.to === nodeId(repo, to) &&
              edge.kind === kind,
          ),
        );
      }

      assert.equal(
        readNode(
          db,
          repo,
          symbol,
        ).fanIn,
        3,
      );

      assert.equal(
        readNode(
          db,
          repo,
          decl("raised", 5),
        ).fanIn,
        0,
      );

      assert.equal(
        readNode(
          db,
          repo,
          decl(
            "raised",
            4,
            "method",
          ),
        ).fanIn,
        2,
      );

      const readPropertyPlaces = (
        target: string,
        page: number,
        pageSize: number,
      ) =>
        readPlaces(
          db,
          repo,
          file,
          target,
          parsePageQuery(
            new URLSearchParams({
              page: String(page),
              pageSize: String(pageSize),
            }),
          ),
        );

      const callPlaces = [];

      for (const page of [0, 1, 2]) {
        const places = readPropertyPlaces(
          symbol,
          page,
          1,
        );

        assert.equal(places.roleCounts.call, 3);
        callPlaces.push(...places.items);
      }

      const renderLine = code.split("\n")[6];

      assert.deepEqual(
        callPlaces.map(({ line, nth, viaType }) => [line, nth, viaType]),
        [
          [6, 0, undefined],
          [7, 0, true],
          [7, 1, true],
        ],
      );

      assert.deepEqual(
        callPlaces.slice(1).map(({ column }) => column),
        [
          renderLine.indexOf("input.raised") + "input.".length + 1,
          renderLine.lastIndexOf("input.raised") + "input.".length + 1,
        ],
      );

      const width = readPropertyPlaces(
        decl("width", 4),
        0,
        10,
      );

      assert.ok(
        width.items.some((place) => place.line === 7 && place.role === "ref"),
      );
    }

    finally {
      db.close();
    }
  });
});

it("keeps a foreign type field separate when its symbol matches the local declaration", () => {
  const file = "entry.ts";
  const symbol = "handler";

  const decl = {
    repo: "app",
    file,
    line: 1,
    role: "decl" as const,
    name: "localHandler",
    symbol,
    originRepo: null,
    originFile: null,
    originSymbol: null,
    lineStart: 1,
    lineEnd: 2,
  };

  const graph = symbolGraph(
    decl.repo,
    [
      decl,
      {
        ...decl,
        role: "call",
        line: 2,
        originRepo: "types",
        originFile: file,
        originSymbol: symbol,
      },
    ],
    symbol,
    {
      repo: "types",
      file,
      symbol,
      keyFile: file,
      keyName: "handler",
      keyLine: 1,
    },
  );

  const local = nodeId(decl.repo, symbol);
  const foreign = nodeId("types", symbol);

  assert.deepEqual(
    graph.nodes.map(({ id }) => id),
    [local, foreign],
  );

  assert.deepEqual(
    graph.edges.map(({ from, to, kind }) => [from, to, kind]),
    [
      [local, foreign, "call"],
      [local, foreign, "type"],
    ],
  );
});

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
