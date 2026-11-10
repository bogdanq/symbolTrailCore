import assert from "node:assert/strict";
import { it } from "node:test";
import { embed } from "../../../../code-index/chunk/index.ts";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import { runCardTool as deliverCardTool } from "../../../dispatch.ts";
import {
  collectDelivery as runCardTool,
  deliveryPart,
} from "../../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { ageCardCache } from "../../model-cache.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

function transition(text: string, action = "page") {
  const line = text.split("\n").find((row) => row.startsWith(action + " "));

  assert.ok(line, text);
  const call = parseMcpCall(line.slice(action.length + 1));
  assert.ok(!("error" in call));

  assert.ok(Array.isArray(call.args.queries));
  const query: unknown = call.args.queries[0];
  assert.ok(query && typeof query === "object" && !Array.isArray(query));

  return { ...call, query: query as Record<string, unknown> };
}

function rankedFixture() {
  const files = Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => {
      const file = "f" + String(index).padStart(2, "0") + ".js";

      return [
        file,
        [
          decl(
            file,
            "foo",
            1,
          ),
        ],
      ];
    }),
  );

  const graph = project({
    ...files,
    "consumer.js": [
      fact(
        "consumer.js",
        "call",
        "alias",
        1,
        {
          origin: { file: "f11.js", symbol: "f11.js///foo/function" },
        },
      ),
    ],
  });

  graph.meta.version = "find-contract";
  setCardLimits(graph, { FIND_NAME: 3 });

  return graph;
}

function pointFiles(text: string) {
  return [...text.matchAll(/^\s+(f\d{2}\.js)(?=:|\s|$)/gm)].map(
    (match) => match[1],
  );
}

it("ranks the entire find selection before paging and rebuilds the same remainder", async () => {
  const graph = rankedFixture();
  const query = { name: "foo" };

  const first = await runCardTool(
    graph,
    "find",
    { queries: [query] },
  );

  assert.match(first, /total 12.*shown 3.*remaining 9/);

  assert.equal(
    pointFiles(first)[0],
    "f11.js",
    first,
  );

  const next = transition(first);
  ageCardCache(graph, 0);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  const fresh = rankedFixture();

  assert.equal(
    await runCardTool(
      fresh,
      next.tool,
      next.args,
    ),
    rest,
  );

  assert.equal(
    await runCardTool(
      graph,
      next.tool,
      next.args,
    ),
    rest,
  );

  const all = await runCardTool(
    graph,
    "find",
    {
      queries: [{ ...query, more: "all" }],
    },
  );

  assert.deepEqual(
    [...pointFiles(first), ...pointFiles(rest)],
    pointFiles(all),
  );

  assert.equal(new Set([...pointFiles(first), ...pointFiles(rest)]).size, 12);
  assert.match(rest, /start 3.*shown 9.*remaining 0.*complete/);
  assert.doesNotMatch(rest, /^page /m);
});

it("opens a single declaration with a callers continuation bound to its actual method", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const graph = project({
    "a.js": [target],
    "b.js": [2, 3, 4].map((line) =>
      fact(
        "b.js",
        "call",
        "foo",
        line,
        {
          origin: { file: "a.js", symbol: target.symbol },
        },
      ),
    ),
  });

  graph.meta.version = "find-contract";
  setCardLimits(graph, { CALLERS_LIST: 1 });

  const first = await runCardTool(
    graph,
    "find",
    {
      queries: [{ name: "foo", file: "a.js" }],
    },
  );

  assert.match(first, /^foo\s+a.js:1/m);
  assert.doesNotMatch(first, /^points /m);
  const next = transition(first);
  assert.equal(next.tool, "callers");

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /^foo\s+a.js:1/m);
  assert.match(rest, /start 1.*shown 2.*remaining 0.*complete/);
  assert.doesNotMatch(rest, /view-changed|^points |^page /m);
});

it("explains collapsed issue hits and opens their raw addresses with the original selectors", async () => {
  const host = decl(
    "a.js",
    "host",
    1,
  );

  const hits = Array.from({ length: 10 }, (_, index) =>
    decl(
      "a.js",
      "todo" + index,
      index + 2,
      {
        declKind: "variable",
        parent: host.symbol,
        symbol: "a.js//host/todo" + index + "/variable",
      },
    ),
  );

  const base = project({ "a.js": [host, ...hits] });
  const sha = "a".repeat(40);

  const graph = graphFromMaps(
    base.fileMap,
    base.factsMap,
    {
      ...base.meta,
      version: "find-contract",
    },
    {
      gitMap: {
        commits: {},
        blame: {},
        decl_lines: {},
        sha_points: {
          [sha]: hits.map((hit) => ({ file: "a.js", symbol: hit.symbol })),
        },
      },
      issueMap: { issues: {}, commit_issue: { [sha]: ["GRAPH-12"] } },
    },
  );

  setCardLimits(graph, { FIND_LIST: 3 });
  const query = { issue: "GRAPH-12", file: "a.js", repo: undefined };

  const first = await runCardTool(
    graph,
    "find",
    { queries: [query] },
  );

  assert.match(first, /grouping.*raw 10.*points 1/);
  assert.match(first, /selection.*total 1.*complete/);
  const raw = transition(first, "open");
  assert.equal(raw.tool, "find");
  assert.equal(raw.query.raw, true);
  assert.equal(raw.query.issue, query.issue);
  assert.equal(raw.query.file, query.file);

  const addresses = await runCardTool(
    graph,
    raw.tool,
    raw.args,
  );

  assert.match(addresses, /total 10.*shown 3.*remaining 7/);
  const next = transition(addresses);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /start 3.*shown 7.*remaining 0.*complete/);
  assert.equal((addresses + "\n" + rest).match(/todo\d+/g)?.length, 10);
  assert.doesNotMatch(rest, /^page /m);
});

for (const extension of ["js", "ts"]) {
  it(
    "keeps same-line find hits distinct across pages (" + extension + ")",
    () => {
      const file = "a." + extension;
      const source = "foo(); foo(); foo();\n";

      return withFiles({ [file]: source }, async (root, abs) => {
        const graph = project(
          {
            [file]: {
              absPath: abs[file],
              facts: extractFacts(source, file).facts,
            },
          },
          root,
        );

        graph.meta.version = "find-contract";
        setCardLimits(graph, { FIND_NAME: 1 });

        await withSqlIndex(graph, async (sql) => {
          setCardLimits(sql, { FIND_NAME: 1 });
          const query = { queries: [{ name: "foo" }] };

          const first = await runCardTool(
            graph,
            "find",
            query,
          );

          assert.equal(
            await runCardTool(
              sql,
              "find",
              query,
            ),
            first,
          );

          assert.match(first, /total 3.*shown 1.*remaining 2/);
          const next = transition(first);

          const rest = await runCardTool(
            graph,
            next.tool,
            next.args,
          );

          assert.equal(
            await runCardTool(
              sql,
              next.tool,
              next.args,
            ),
            rest,
          );

          assert.match(rest, /start 1.*shown 2.*remaining 0.*complete/);

          const columns = [...(first + "\n" + rest).matchAll(/\b1:(\d+)/g)].map(
            (match) => Number(match[1]),
          );

          assert.deepEqual(columns, [1, 8, 15]);
        });
      });
    },
  );
}

async function withSqlIndex(
  graph: GraphData,
  run: (sql: QuerySource) => Promise<void>,
): Promise<void> {
  const db = openIndex(":memory:");
  const repo = graph.repo ?? "app";

  try {
    writeRepo(
      db,
      repo,
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: graph.gitMap ?? {
          commits: {},
          blame: {},
          decl_lines: {},
          sha_points: {},
        },
        issueMap: graph.issueMap ?? { issues: {}, commit_issue: {} },
        chunkMap: graph.chunkMap ?? { chunks: [] },
      },
      { root: graph.meta.root, at: "find-contract" },
    );

    const sqlGraph = graphFromMaps(
      readFileSkeleton(db, repo),
      {},
      graph.meta,
    );

    sqlGraph.repo = graph.repo;
    sqlGraph.sql = { db, repo };
    const index = indexFromMaps([sqlGraph], graph.meta);
    index.db = db;
    index.dbPath = ":memory:";
    await run(index);
  }

  finally {
    db.close();
  }
}

it("preserves the default 40-point name overview and returns only its remaining point", async () => {
  const graph = project({
    "a.js": Array.from({ length: 41 }, (_, index) =>
      fact(
        "a.js",
        "call",
        "foo",
        index + 1,
      ),
    ),
  });

  graph.meta.version = "find-contract";

  const first = await runCardTool(
    graph,
    "find",
    { queries: [{ name: "foo" }] },
  );

  assert.match(first, /total 41.*shown 40.*remaining 1/);
  const next = transition(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /total 41.*start 40.*shown 1.*remaining 0.*complete/);
  assert.match(rest, /a.js:41 call foo/);
  assert.doesNotMatch(rest, /^page /m);
});

async function annotatedFixture() {
  const embedding = await embed("todo opaque");

  const hits = Array.from({ length: 201 }, (_, index) =>
    decl(
      "a.js",
      "hit" + index,
      index + 1,
    ),
  );

  const other = decl(
    "b.js",
    "excluded",
    1,
  );

  const base = project({ "a.js": hits, "b.js": [other] });
  const sha = "d".repeat(40);

  const graph = graphFromMaps(
    base.fileMap,
    base.factsMap,
    {
      ...base.meta,
      version: "find-contract",
    },
    {
      repo: "app",
      gitMap: {
        commits: {
          [sha]: { author: "fixture", at: "2026-10-25", message: "GRAPH-12" },
        },
        blame: {},
        decl_lines: {},
        sha_points: {
          [sha]: [
            ...hits.map((hit) => ({ file: "a.js", symbol: hit.symbol })),
            { file: "b.js", symbol: other.symbol },
          ],
        },
      },
      issueMap: { issues: {}, commit_issue: { [sha]: ["GRAPH-12"] } },
      chunkMap: {
        chunks: [
          ...hits.map((hit) => ({ ...hit, file: "a.js" })),
          { ...other, file: "b.js" },
        ].map((hit) => ({
          file: hit.file,
          symbol: hit.symbol,
          line: hit.line,
          span_start: 0,
          span_end: 11,
          text: "todo opaque",
          embedding,
        })),
      },
    },
  );

  return { graph, sha };
}

it("keeps issue, sha and semantic selectors, file scope, and their 200/40 limits in maps and SQLite", async () => {
  const { graph, sha } = await annotatedFixture();

  await withSqlIndex(graph, async (sql) => {
    for (const selectors of [
      { issue: "GRAPH-12" },
      { sha },
      { q: "todo" },
      { q: "opaque" },
    ]) {
      const query = { ...selectors, file: "a.js", repo: "app", raw: true };
      const limit = "q" in selectors && selectors.q === "opaque" ? 40 : 200;

      const first = await runCardTool(
        graph,
        "find",
        { queries: [query] },
      );

      const sqlFirst = await runCardTool(
        sql,
        "find",
        { queries: [query] },
      );

      assert.match(
        first,
        new RegExp(
          "total 201.*shown " + limit + ".*remaining " + (201 - limit),
        ),
      );

      assert.equal(sqlFirst, first);
      assert.doesNotMatch(first, /excluded|b.js/);
      const next = transition(first);

      for (const [key, value] of Object.entries(query))
        assert.equal(next.query[key], value);

      const rest = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      assert.equal(
        await runCardTool(
          sql,
          next.tool,
          next.args,
        ),
        rest,
      );

      assert.match(rest, /remaining 0.*complete/);
      assert.doesNotMatch(rest, /excluded|b.js|^page /m);

      for (const change of [
        { repo: "other" },
        { file: "b.js" },
        { line: 1 },
        { column: 1 },
        { raw: false },
      ]) {
        const changed = await runCardTool(
          graph,
          next.tool,
          {
            queries: [{ ...next.query, ...change }],
          },
        );

        assert.match(changed, /^view-changed:.*\nrestart find/);
      }
    }
  });
});

it("keeps a file selection through transport pages without expanding the original name search", async () => {
  const graph = project({
    "a.js": Array.from({ length: 2000 }, (_, index) =>
      fact(
        "a.js",
        "call",
        "foo",
        index + 1,
      ),
    ),
    "b.js": [
      fact(
        "b.js",
        "call",
        "foo",
        9999,
      ),
    ],
  });

  graph.meta.version = "find-contract";
  const query = { name: "foo", more: "a.js", raw: true };

  const batch = await deliverCardTool(
    graph,
    "find",
    {
      queries: Array.from({ length: 8 }, () => query),
    },
  );

  const first = batch.split(/^\[2\]\n/m)[0]!;
  assert.match(first, /^delivery .*partial/m);
  assert.match(first, /selection "a.js".*total 2000/);
  assert.doesNotMatch(first, /b.js/);
  const next = transition(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.doesNotMatch(rest, /b.js|^page /m);

  const received = deliveryPart(first.replace(/^\[1\]\n/, "")) + rest;

  assert.match(received, /selection "a.js".*remaining 0.*complete/);

  const locations = [...received.matchAll(/^\s+(?:a.js:)?(\d+)(?=\s|$)/gm)];

  assert.equal(locations.length, 2000);
  assert.equal(new Set(locations.map((match) => match[1])).size, 2000);
});

it("keeps column-selected declarations and multiple same-named declarations at their exact addresses", () => {
  const source =
    "function one() { function foo() {} } function two() { function foo() {} }\n";

  return withFiles({ "a.js": source }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(source, "a.js").facts,
        },
      },
      root,
    );

    const sha = "f".repeat(40);

    const declarations = graph.factsMap["a.js"].facts.filter(
      (hit) => hit.role === "decl" && hit.name === "foo",
    );

    graph.gitMap = {
      commits: {},
      blame: {},
      decl_lines: {},
      sha_points: {
        [sha]: declarations.map((hit) => ({
          file: "a.js",
          symbol: hit.symbol,
        })),
      },
    };

    const fromCommit = await runCardTool(
      graph,
      "find",
      { queries: [{ sha, raw: true }] },
    );

    assert.match(fromCommit, /total 2.*shown 2.*complete/);

    const column = source.lastIndexOf("foo") + 1;

    const selected = await runCardTool(
      graph,
      "find",
      {
        queries: [{ file: "a.js", line: 1, column }],
      },
    );

    assert.match(selected, /total 1.*shown 1.*complete/);
    assert.match(selected, new RegExp("a.js:1:" + column + " decl foo"));
    assert.doesNotMatch(selected, /callers|^page /m);

    setCardLimits(graph, { FIND_NAME: 1 });

    const first = await runCardTool(
      graph,
      "find",
      {
        queries: [{ name: "foo", raw: true }],
      },
    );

    assert.match(first, /total 2.*shown 1.*remaining 1/);
    const next = transition(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /start 1.*shown 1.*remaining 0.*complete/);

    const columns = [...(first + "\n" + rest).matchAll(/\b1:(\d+)/g)].map(
      (match) => Number(match[1]),
    );

    assert.deepEqual(
      columns.sort((left, right) => left - right),
      [source.indexOf("foo") + 1, column],
    );
  });
});

it("preserves empty reasons and propagates index read failures instead of claiming completeness", async () => {
  const graph = project({ "a.js": [] });

  for (const query of [
    { name: "missing" },
    { q: "" },
    { issue: "missing" },
    { sha: "missing" },
  ]) {
    const expected =
      "name" in query ? "no-name" : "q" in query ? "no-semantic" : "no-issue";

    assert.equal(
      await runCardTool(
        graph,
        "find",
        { queries: [query] },
      ),
      expected,
    );

    assert.equal(
      await runCardTool(
        graph,
        "find",
        { queries: [{ ...query, more: "all" }] },
      ),
      expected,
    );
  }

  assert.match(
    await runCardTool(
      graph,
      "find",
      { queries: [{ file: "missing.js", line: 1 }] },
    ),
    /Файл не найден/,
  );

  assert.match(
    await runCardTool(
      graph,
      "find",
      { queries: [{ name: "foo", raw: "true" }] },
    ),
    /^invalid-input:/,
  );

  Object.defineProperty(
    graph,
    "factsMap",
    {
      get() {
        throw new Error("index read failed");
      },
    },
  );

  await assert.rejects(
    runCardTool(
      graph,
      "find",
      { queries: [{ name: "foo" }] },
    ),
    /index read failed/,
  );
});
