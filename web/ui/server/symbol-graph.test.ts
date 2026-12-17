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
import { isGraphPage } from "../src/api/graph/handlers.ts";
import { symbolGraph } from "../src/pages/symbol/utils/view.ts";
import { describeEdge } from "../src/shared/components/graph/edge-label.ts";
import { nodeId } from "../src/shared/utils/node-id.ts";
import { readChain } from "./chain.ts";
import { readNode } from "./node.ts";
import { parsePageQuery } from "./page.ts";
import { readPlaces } from "./symbol-places.ts";
import { readGraph } from "./test/graph.ts";

for (const file of ["a.jsx", "a.tsx"]) {
  it(`links result declarations and pages their uses without inflating fanIn in ${file}`, () => {
    const code = `function save() {}
function remove() {}
function foo(flag = true) {
  function r2() {}
  return { res: save, r2, r3: 42, r4: flag ? save : remove };
}
const {
  res, r2,
  r3, r4,
} = foo();
res();
res;
function use() {
  r2();
  <Component prop={r3} />;
  r4();
}
function shadow(res) { res(); }
const {res: alias} = foo();
alias();`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap, context } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      const factsMap = buildFactsMap(fileMap, { context });
      const repo = "app";
      const db = openIndex(":memory:");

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

        const producer = factsMap[file].facts.find(
          (fact) => fact.role === "decl" && fact.name === "foo",
        );

        assert.ok(producer);
        const symbol = producer.symbol;
        const places = [];

        for (let page = 0; page < 3; page += 1) {
          const result = readPlaces(
            db,
            repo,
            file,
            symbol,
            parsePageQuery(
              new URLSearchParams({ page: String(page), pageSize: "3" }),
            ),
          );

          assert.equal(result.total, 8);
          assert.equal(result.possibleTotal, 0);
          assert.equal(result.resultCounts?.call, 4);
          assert.equal(result.resultCounts?.ref, 2);
          places.push(...result.items);
        }

        assert.deepEqual(
          places.map((p) => [
            p.line,
            p.role,
            p.name,
            p.resultUsage ?? false,
            p.via ?? null,
          ]),
          [
            [10, "call", "foo", false, null],
            [11, "call", "res", true, "save"],
            [14, "call", "r2", true, null],
            [16, "call", "r4", true, null],
            [19, "call", "foo", false, null],
            [20, "call", "alias", true, "save"],
            [12, "ref", "res", true, "save"],
            [15, "ref", "r3", true, null],
          ],
        );

        assert.deepEqual(places[3].candidates?.names, ["save", "remove"]);
        assert.equal(places[7].jsxAttr, "prop");

        const res = factsMap[file].facts.find(
          (fact) => fact.initializedBy === symbol && fact.name === "res",
        );

        assert.ok(res);

        const local = readPlaces(
          db,
          repo,
          file,
          res.symbol,
          parsePageQuery(new URLSearchParams()),
        );

        assert.deepEqual(
          local.items.map((row) => [row.line, row.via, row.resultUsage]),
          [
            [11, "save", undefined],
            [12, "save", undefined],
          ],
        );

        assert.equal(
          readNode(
            db,
            repo,
            symbol,
          ).fanIn,
          2,
        );

        const graph = readGraph(
          db,
          new URLSearchParams({ kind: "symbol", repo, file, symbol }),
        );

        assert.ok(isGraphPage(graph));

        const links = graph.edges.filter((edge) => edge.kind === "result");

        assert.ok(links.every((edge) => edge.to === nodeId(repo, symbol)));

        assert.deepEqual(links.map(describeEdge).sort(), [
          "результат · alias:19",
          "результат · r2:8",
          "результат · r3:9",
          "результат · r4:9",
          "результат · res:8",
        ]);

        const caller = graph.nodes.find((node) => node.label === "use");

        assert.ok(caller);
        const bindings = new Set(links.map((edge) => edge.from));

        assert.deepEqual(
          graph.edges
            .filter((edge) => edge.from === caller.id && bindings.has(edge.to))
            .map((edge) => [edge.kind, edge.site?.name]),
          [
            ["call", "r2"],
            ["ref", "r3"],
            ["call", "r4"],
          ],
        );
      }

      finally {
        db.close();
      }
    });
  });
}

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
