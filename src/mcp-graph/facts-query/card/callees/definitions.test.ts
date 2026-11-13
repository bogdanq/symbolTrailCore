import { it } from "node:test";
import assert from "node:assert/strict";
import { runCardTool } from "../../../dispatch";
import { indexFromMaps } from "../../../load";
import { decl, fact, project, withFiles } from "../fixture";
import { setCardLimits } from "../shared/limits";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store";
import { graphFromMaps } from "../../../load";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`groups non-adjacent definitions by file and retains ranges and via calls (${extension})`, () => {
    const host = `host.${extension}`;
    const targets = `targets.${extension}`;
    const other = `other.${extension}`;

    const sources = {
      [host]: [
        "function host() {",
        "  first();",
        "  middle();",
        "  last();",
        "}",
      ].join("\n"),
      [targets]: [
        "function first() {",
        "  return 1;",
        "}",
        "",
        "function last() {",
        "  return 2;",
        "}",
      ].join("\n"),
      [other]: "function middle() {\n  return 3;\n}",
    };

    return withFiles(sources, async (root) => {
      const graph = graphFromSources(root, sources);

      const text = await runCardTool(
        graph,
        "callees",
        { queries: [{ file: host, symbol: "host" }] },
      );

      assert.match(text, /definitions=3 new=3 prior=0/);

      assert.ok(
        text.includes(
          [
            "definitions",
            ` ${targets}`,
            "  1-3 function first",
            `   via first ${host}:2`,
            "  5-7 function last",
            `   via last ${host}:4`,
            "",
            ` middle function ${other}:1-3`,
            `  via middle ${host}:3`,
          ].join("\n"),
        ),
        text,
      );
    });
  });
}

function definitionRows(text: string) {
  const rows: string[] = [];
  let depth: number | undefined;

  for (const line of text.split("\n")) {
    const indent = line.length - line.trimStart().length;

    if (line.trim() === "definitions") depth = indent;

    else if (depth != null) {
      if (!line) continue;

      if (indent <= depth) depth = undefined;

      else if (indent === depth + 1) rows.push(` ${line.trimStart()}`);
    }
  }

  return rows;
}

it("shows the indexed definition address of an alias without an unsupported transition", () =>
  withFiles(
    {
      "a.js": "function foo() { return local(); }",
      "b.js": "function bar() { return 42; }",
    },
    async (root, abs) => {
      const target = decl(
        "b.js",
        "bar",
        1,
        { span_start: 0, span_end: 29 },
      );

      const parent = decl(
        "a.js",
        "foo",
        1,
      );

      const graph = project(
        {
          "a.js": {
            absPath: abs["a.js"],
            facts: [
              parent,
              fact(
                "a.js",
                "call",
                "local",
                1,
                {
                  parent: parent.symbol,
                  origin: { file: "b.js", symbol: target.symbol },
                  likely: "imported",
                },
              ),
            ],
          },
          "b.js": { absPath: abs["b.js"], facts: [target] },
        },
        root,
      );

      graph.meta.version = "definitions-fixture";

      const text = await runCardTool(
        graph,
        "callees",
        { queries: [{ file: "a.js", symbol: "foo" }] },
      );

      assert.match(text, /definitions=1/);
      assert.match(text, /bar function b\.js:1/);
      assert.match(text, /via local/);
      assert.match(text, /via local.*likely imported/);
      assert.deepEqual(definitionRows(text), [" bar function b.js:1"]);
      assert.doesNotMatch(text, /\bopen\b/);
    },
  ));

it("deduplicates definitions only within the selected calls and keeps callbacks and missing origins honest", async () => {
  const parent = decl(
    "a.js",
    "foo",
    1,
  );

  const bar = decl(
    "b.js",
    "bar",
    1,
  );

  const callback = decl(
    "a.js",
    "cb",
    1,
    { declKind: "parameter" },
  );

  const graph = project({
    "a.js": [
      parent,
      callback,
      ...[2, 3].map((line) =>
        fact(
          "a.js",
          "call",
          "alias",
          line,
          {
            parent: parent.symbol,
            origin: { file: "b.js", symbol: bar.symbol },
          },
        ),
      ),
      fact(
        "a.js",
        "call",
        "cb",
        4,
        {
          parent: parent.symbol,
          origin: { file: "a.js", symbol: callback.symbol },
        },
      ),
      fact(
        "a.js",
        "call",
        "unknown",
        5,
        { parent: parent.symbol },
      ),
      fact(
        "a.js",
        "call",
        "missing",
        6,
        { parent: parent.symbol, origin: { file: "b.js", symbol: "missing" } },
      ),
    ],
    "b.js": [
      bar,
      decl(
        "b.js",
        "unknown",
        8,
      ),
      decl(
        "b.js",
        "missing",
        9,
      ),
    ],
  });

  setCardLimits(graph, { CALLEES_LIST: 1 });

  const first = await runCardTool(
    graph,
    "callees",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  const all = await runCardTool(
    graph,
    "callees",
    { queries: [{ file: "a.js", symbol: "foo", more: "all" }] },
  );

  const callbackOnly = await runCardTool(
    graph,
    "callees",
    { queries: [{ file: "a.js", symbol: "foo", more: "cb" }] },
  );

  assert.match(first, /definitions=1/);
  assert.doesNotMatch(first, /cb parameter/);
  assert.match(all, /definitions=2/);
  assert.equal(definitionRows(all).length, 2);
  assert.match(all, /cb parameter a\.js:1/);
  assert.doesNotMatch(all, /unknown function|missing function/);
  assert.match(callbackOnly, /definitions=1/);
  assert.doesNotMatch(callbackOnly, /bar function/);
});

it("keeps identical destination names and file ids separate across repositories", async () => {
  const caller = decl(
    "a.js",
    "foo",
    1,
  );

  const target = decl(
    "b.js",
    "bar",
    1,
  );

  const one = project({
    "a.js": [
      caller,
      ...["one", "two"].map((repo, index) =>
        fact(
          "a.js",
          "call",
          "bar",
          index + 2,
          {
            parent: caller.symbol,
            origin: { file: "b.js", symbol: target.symbol, repo },
          },
        ),
      ),
    ],
    "b.js": [target],
  });

  const two = project({ "b.js": [target] });

  const index = indexFromMaps(
    [
      { ...one, repo: "one" },
      { ...two, repo: "two" },
    ],
    { root: "/fixture" },
  );

  const text = await runCardTool(
    index,
    "callees",
    { queries: [{ file: "a.js", symbol: "foo", repo: "one" }] },
  );

  const rows = definitionRows(text);

  assert.match(text, /definitions=2/);

  assert.deepEqual(rows, [" bar function b.js:1", " bar function b.js:1"]);

  assert.match(text, /\n definitions\n  bar function b\.js:1/);
  assert.match(text, /^repo one$/m);

  assert.equal(
    (text.match(/\brepo one\b/g) ?? []).length,
    3,
    text,
  );

  assert.match(text, /\nrepo two\n definitions\n  bar function b\.js:1/);
  assert.match(text, /^   via bar a\.js:3 repo one$/m);
});

it("returns the same definition addresses from SQL as from maps", () =>
  withFiles(
    { "a.js": "function foo() { alias(); }", "b.js": "function bar() {}" },
    async (root, abs) => {
      const target = decl(
        "b.js",
        "bar",
        1,
        { span_start: 0, span_end: 17 },
      );

      const parent = decl(
        "a.js",
        "foo",
        1,
      );

      const graph = project(
        {
          "a.js": {
            absPath: abs["a.js"],
            facts: [
              parent,
              fact(
                "a.js",
                "call",
                "alias",
                1,
                {
                  parent: parent.symbol,
                  origin: { file: "b.js", symbol: target.symbol },
                },
              ),
            ],
          },
          "b.js": { absPath: abs["b.js"], facts: [target] },
        },
        root,
      );

      const db = openIndex(`${root}/index.sqlite`);

      try {
        writeRepo(
          db,
          "app",
          {
            fileMap: graph.fileMap,
            factsMap: graph.factsMap,
            gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root, at: "t" },
        );

        const sqlGraph = graphFromMaps(
          readFileSkeleton(db, "app"),
          {},
          { root },
        );

        sqlGraph.sql = { db, repo: "app" };

        const index = indexFromMaps([sqlGraph], {
          root,
          version: "definitions-fixture",
        });

        index.db = db;
        const args = { file: "a.js", symbol: "foo" };

        const actual = definitionRows(
          await runCardTool(
            index,
            "callees",
            { queries: [args] },
          ),
        );

        const expected = definitionRows(
          await runCardTool(
            graph,
            "callees",
            { queries: [args] },
          ),
        );

        assert.deepEqual(actual, expected);
        assert.equal(actual.length, 1);

        assert.deepEqual(actual, [" bar function b.js:1"]);
      }

      finally {
        db.close();
      }
    },
  ));
