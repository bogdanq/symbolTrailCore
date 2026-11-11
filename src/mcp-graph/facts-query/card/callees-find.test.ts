import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calleesCard, findCard } from "./index.ts";
import { decl, fact, nextCount, project, withFiles } from "./fixture.ts";
import { setCardLimits } from "./shared/limits.ts";
import { GIT_SHA, sample, sampleGit } from "../fixtures.ts";
import { graphFromMaps } from "../../load.ts";
import { file } from "../fixtures.ts";

const foo = "a.js///foo/function";

function body(
  names: { name: string; line: number; args?: string[]; symbol?: string }[],
) {
  return project({
    "a.js": {
      facts: [
        decl(
          "a.js",
          "foo",
          1,
          { symbol: foo, signature: "function foo()" },
        ),
        ...names.map((item) =>
          fact(
            "a.js",
            "call",
            item.name,
            item.line,
            {
              symbol: item.symbol ?? `a.js/foo//${item.name}/call${item.line}`,
              parent: foo,
              ...(item.args ? { args: item.args } : {}),
            },
          ),
        ),
      ],
      exports: ["foo"],
    },
  });
}

describe("callees", () => {
  describe("below limit", () => {
    it("full list, no next", () => {
      const src = body([
        { name: "bar", line: 2 },
        { name: "baz", line: 3 },
      ]);

      setCardLimits(src, { CALLEES_LIST: 3 });

      const text = calleesCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callees"), 0);
      assert.ok(text.includes("calls 2"), text);
      assert.ok(text.includes("bar"), text);
      assert.ok(text.includes("baz"), text);
    });

    it("one name with several calls prints the name once", () => {
      const src = body([
        { name: "bar", line: 2, symbol: "a.js/foo//bar/call2" },
        { name: "bar", line: 4, args: ["a"], symbol: "a.js/foo//bar/call4" },
      ]);

      const text = calleesCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("  a.js\n    bar\n      2\n      4 (a)"), text);
      assert.equal(text.includes("a.js:2"), false);
    });

    it("two names on one line stay one row", () => {
      const text = withFiles(
        { "a.js": "function foo() {\nbar(baz());\n}\n" },
        (root, abs) => {
          const src = project(
            {
              "a.js": {
                absPath: abs["a.js"],
                exports: ["foo"],
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: foo, signature: "function foo()" },
                  ),
                  fact(
                    "a.js",
                    "call",
                    "baz",
                    2,
                    {
                      symbol: "a.js/foo//baz/call",
                      parent: foo,
                    },
                  ),
                  fact(
                    "a.js",
                    "call",
                    "bar",
                    2,
                    {
                      symbol: "a.js/foo//bar/call",
                      parent: foo,
                    },
                  ),
                ],
              },
            },
            root,
          );

          return calleesCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      const hits = text
        .split("\n")
        .filter((line) => line.includes("bar(baz())"));

      assert.equal(
        hits.length,
        1,
        text,
      );

      assert.ok(hits[0]?.includes("call bar baz  bar(baz())"), text);
    });

    it("multiline call starts at the call line", () => {
      const text = withFiles(
        {
          "a.js": [
            "function foo() {",
            "  lines.push(",
            "    `fanIn ${m.fanIn}`,",
            "  );",
            "}",
          ].join("\n"),
        },
        (root, abs) => {
          const src = project(
            {
              "a.js": {
                absPath: abs["a.js"],
                exports: ["foo"],
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: foo, signature: "function foo()" },
                  ),
                  fact(
                    "a.js",
                    "call",
                    "push",
                    2,
                    {
                      object: "lines",
                      symbol: "a.js/foo//push/call",
                      parent: foo,
                    },
                  ),
                ],
              },
            },
            root,
          );

          return calleesCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      assert.ok(text.includes("lines.push( `fanIn ${m.fanIn}`, );"), text);
      assert.equal(text.includes("function foo"), true);
    });

    it("a brace inside a template does not end the call", () => {
      const text = withFiles(
        {
          "a.js": [
            "function foo() {",
            "  lines.push(",
            "    `a }`,",
            "  );",
            "}",
          ].join("\n"),
        },
        (root, abs) => {
          const src = project(
            {
              "a.js": {
                absPath: abs["a.js"],
                exports: ["foo"],
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: foo, signature: "function foo()" },
                  ),
                  fact(
                    "a.js",
                    "call",
                    "push",
                    2,
                    {
                      object: "lines",
                      symbol: "a.js/foo//push/call",
                      parent: foo,
                    },
                  ),
                ],
              },
            },
            root,
          );

          return calleesCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      assert.ok(text.includes("lines.push( `a }`, );"), text);
    });

    it("return suffix has no leading colon", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo, signature: "function foo(): string" },
            ),
          ],
          exports: ["foo"],
        },
      });

      const text = calleesCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("return string"), text);
      assert.equal(text.includes("return :"), false);
    });
  });

  describe("at limit", () => {
    it("full list, no next", () => {
      const src = body([
        { name: "bar", line: 2 },
        { name: "baz", line: 3 },
        { name: "qux", line: 4 },
      ]);

      setCardLimits(src, { CALLEES_LIST: 3 });

      const text = calleesCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callees"), 0);
      assert.ok(text.includes("qux"), text);
    });
  });

  describe("above limit", () => {
    it("truncated list with one next", () => {
      const src = body([
        { name: "bar", line: 2 },
        { name: "baz", line: 3 },
        { name: "qux", line: 4 },
        { name: "zed", line: 5 },
      ]);

      setCardLimits(src, { CALLEES_LIST: 3 });

      const text = calleesCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callees"), 1);

      assert.ok(
        text.includes(
          'next callees({ file: "a.js", symbol: "foo", more: "page:',
        ),
        text,
      );

      assert.ok(text.includes("calls 4"), text);
    });

    it("manual more all starts from the beginning without a second next", () => {
      const src = body([
        { name: "bar", line: 2 },
        { name: "baz", line: 3 },
        { name: "qux", line: 4 },
        { name: "zed", line: 5 },
      ]);

      setCardLimits(src, { CALLEES_LIST: 3 });

      const text = calleesCard(src, {
        file: "a.js",
        symbol: "foo",
        more: "all",
      });

      assert.equal(nextCount(text, "callees"), 0);
      assert.ok(text.includes("zed"), text);
    });

    it("more name returns that name only", () => {
      const src = body([
        { name: "bar", line: 2, symbol: "a.js/foo//bar/call2" },
        { name: "bar", line: 4, symbol: "a.js/foo//bar/call4" },
        { name: "baz", line: 3 },
        { name: "qux", line: 5 },
      ]);

      setCardLimits(src, { CALLEES_LIST: 1 });

      const text = calleesCard(src, {
        file: "a.js",
        symbol: "foo",
        more: "bar",
      });

      assert.equal(nextCount(text, "callees"), 0);
      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("baz"),
        false,
        text,
      );

      assert.equal(
        text.includes("qux"),
        false,
        text,
      );
    });
  });

  describe("anonymous", () => {
    it("line selects which body", () => {
      const early = "b.js/early/anonymous/function";
      const late = "b.js/late/anonymous/function";

      const src = project({
        "b.js": [
          decl(
            "b.js",
            "anonymous",
            127,
            { symbol: early },
          ),
          decl(
            "b.js",
            "anonymous",
            158,
            { symbol: late },
          ),
          fact(
            "b.js",
            "call",
            "baz",
            128,
            {
              symbol: "b.js/early/baz/call",
              parent: early,
            },
          ),
          fact(
            "b.js",
            "call",
            "qux",
            159,
            {
              symbol: "b.js/late/qux/call",
              parent: late,
            },
          ),
        ],
      });

      const first = calleesCard(src, { file: "b.js", symbol: "anonymous" });

      const opened = calleesCard(src, {
        file: "b.js",
        symbol: "anonymous",
        line: 158,
      });

      assert.ok(first.includes("baz"), first);

      assert.equal(
        first.includes("qux"),
        false,
        first,
      );

      assert.ok(opened.includes("qux"), opened);

      assert.equal(
        opened.includes("baz"),
        false,
        opened,
      );
    });
  });
});

function named(lines: number[]) {
  return project({
    "a.js": lines.map((line) =>
      decl(
        "a.js",
        "foo",
        line,
        { symbol: `a.js///foo/function${line}` },
      ),
    ),
    "b.js": [
      decl(
        "b.js",
        "foo",
        1,
        { symbol: "b.js///foo/function" },
      ),
    ],
  });
}

describe("find", () => {
  describe("below limit", () => {
    it("full list, no next", async () => {
      const src = named([1]);

      setCardLimits(src, { FIND_NAME: 3 });

      const text = await findCard(src, { name: "foo" });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("points 2"), text);
    });

    it("one site keeps the role and the name", async () => {
      const bar = "b.js///bar/function";

      const src = project({
        "a.js": [
          decl(
            "a.js",
            "foo",
            1,
            { symbol: foo },
          ),
        ],
        "b.js": [
          decl(
            "b.js",
            "bar",
            1,
            { symbol: bar },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            3,
            {
              parent: bar,
              origin: { file: "a.js", symbol: foo },
            },
          ),
        ],
      });

      const text = await findCard(src, { name: "foo" });

      assert.match(text, /b\.js:3 call foo/);
    });

    it("several sites of one role hoist the role and parent address", async () => {
      const bar = "b.js///bar/function";

      const src = project({
        "b.js": [
          decl(
            "b.js",
            "bar",
            1,
            { symbol: bar },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            10,
            {
              symbol: "b.js//bar/foo/call10",
              parent: bar,
            },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            12,
            {
              symbol: "b.js//bar/foo/call12",
              parent: bar,
            },
          ),
        ],
      });

      const text = await findCard(src, { name: "foo" });

      assert.ok(text.includes("    call\n      bar:1\n        10 12"), text);
    });

    it("mixed roles keep the role on the line", async () => {
      const src = project({
        "a.js": [
          decl(
            "a.js",
            "foo",
            1,
            { symbol: foo },
          ),
          fact(
            "a.js",
            "call",
            "foo",
            4,
            { origin: { file: "a.js", symbol: foo } },
          ),
        ],
      });

      const text = await findCard(src, { name: "foo" });

      assert.ok(text.includes("decl"), text);
      assert.ok(text.includes("call"), text);
    });

    it("file and line keep each decl name and skip the limit", async () => {
      const src = project({
        "a.js": [
          decl(
            "a.js",
            "foo",
            2,
            { symbol: foo },
          ),
          decl(
            "a.js",
            "src",
            2,
            {
              symbol: "a.js//foo/src/parameter",
              declKind: "parameter",
              parent: foo,
            },
          ),
          decl(
            "a.js",
            "extra",
            9,
          ),
        ],
      });

      setCardLimits(src, { FIND_NAME: 1 });

      const text = await findCard(src, { file: "a.js", line: 2 });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("foo"), text);
      assert.ok(text.includes("src"), text);
      assert.equal(text.includes("extra"), false);
    });
  });

  describe("at limit", () => {
    it("full list, no next", async () => {
      const src = named([1, 2]);

      setCardLimits(src, { FIND_NAME: 3 });

      const text = await findCard(src, { name: "foo" });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("points 3"), text);
    });
  });

  describe("above limit", () => {
    it("truncated list with one next", async () => {
      const src = named([1, 2, 3]);

      setCardLimits(src, { FIND_NAME: 2 });

      const text = await findCard(src, { name: "foo" });

      assert.equal(nextCount(text, "find"), 1);
      assert.ok(text.includes('next find({ name: "foo", more: "page:'), text);
      assert.ok(text.includes("points 4"), text);
    });

    it("manual more all starts from the beginning without a second next", async () => {
      const src = named([1, 2, 3]);

      setCardLimits(src, { FIND_NAME: 2 });

      const text = await findCard(src, { name: "foo", more: "all" });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("b.js"), text);
      assert.ok(text.includes("a.js"), text);
    });

    it("decl stays in the cap ahead of earlier calls", async () => {
      const src = project({
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            2,
            { symbol: "b.js///foo/call2" },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            3,
            { symbol: "b.js///foo/call3" },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            4,
            { symbol: "b.js///foo/call4" },
          ),
        ],
        "a.js": [
          decl(
            "a.js",
            "foo",
            1,
            { symbol: foo },
          ),
        ],
      });

      setCardLimits(src, { FIND_NAME: 2 });

      const text = await findCard(src, { name: "foo" });
      const declAt = text.indexOf("decl");
      const callAt = text.indexOf("call");

      assert.ok(declAt >= 0 && callAt > declAt, text);
      assert.equal(text.includes("b.js:3"), false);
      assert.equal(text.includes("b.js:4"), false);
      assert.equal(nextCount(text, "find"), 1);
    });

    it("more file returns that file only", async () => {
      const src = named([1, 2, 3]);

      setCardLimits(src, { FIND_NAME: 1 });

      const text = await findCard(src, { name: "foo", more: "a.js" });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("a.js"), text);
      assert.equal(text.includes("b.js"), false);
    });
  });

  describe("issue and sha", () => {
    it("below the list limit has no next", async () => {
      const sha = "d".repeat(40);

      const facts = [1, 2].map((line) =>
        decl(
          "a.js",
          `f${line}`,
          line,
        ),
      );

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        { "a.js": { facts } },
        { root: "/proj" },
        {
          gitMap: {
            commits: {},
            blame: {},
            decl_lines: {},
            sha_points: {
              [sha]: facts.map((item) => ({
                file: "a.js",
                symbol: item.symbol,
              })),
            },
          },
        },
      );

      setCardLimits(src, { FIND_LIST: 3 });

      const text = await findCard(src, { sha });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("f1"), text);
      assert.ok(text.includes("f2"), text);
    });

    it("at the list limit has no next", async () => {
      const sha = "d".repeat(40);

      const facts = [1, 2, 3].map((line) =>
        decl(
          "a.js",
          `f${line}`,
          line,
        ),
      );

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        { "a.js": { facts } },
        { root: "/proj" },
        {
          gitMap: {
            commits: {},
            blame: {},
            decl_lines: {},
            sha_points: {
              [sha]: facts.map((item) => ({
                file: "a.js",
                symbol: item.symbol,
              })),
            },
          },
        },
      );

      setCardLimits(src, { FIND_LIST: 3 });

      const text = await findCard(src, { sha });

      assert.equal(nextCount(text, "find"), 0);
      assert.ok(text.includes("f3"), text);
    });

    it("above the list limit has one next", async () => {
      const sha = "d".repeat(40);

      const facts = [1, 2, 3, 4].map((line) =>
        decl(
          "a.js",
          `f${line}`,
          line,
        ),
      );

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        { "a.js": { facts } },
        { root: "/proj" },
        {
          gitMap: {
            commits: {
              [sha]: {
                author: "t",
                at: "2024-01-02T00:00:00Z",
                message: "touch foo",
              },
            },
            blame: {},
            decl_lines: {},
            sha_points: {
              [sha]: facts.map((item) => ({
                file: "a.js",
                symbol: item.symbol,
              })),
            },
          },
        },
      );

      setCardLimits(src, { FIND_LIST: 3 });

      const text = await findCard(src, { sha });

      assert.equal(nextCount(text, "find"), 1);
      assert.ok(text.includes("t  2024-01-02  touch foo"), text);
      assert.ok(text.includes(`next find({ sha: "${sha}", more: "page:`), text);

      const all = await findCard(src, { sha, more: "all" });

      assert.equal(nextCount(all, "find"), 0);
      assert.ok(all.includes("f4"), all);
    });

    it("lifts anonymous to the named function", async () => {
      const text = await withFiles(
        { "a.js": "function bar() {\n  const rows = 1;\n}\n" },
        (root, abs) => {
          const bar = "a.js///bar/function";
          const anon = "a.js//bar/anonymous/function";
          const sha = "c".repeat(40);

          const src = graphFromMaps(
            { "a.js": file("a.js", { absPath: abs["a.js"] }) },
            {
              "a.js": {
                facts: [
                  decl(
                    "a.js",
                    "bar",
                    1,
                    { symbol: bar, signature: "function bar()" },
                  ),
                  decl(
                    "a.js",
                    "anonymous",
                    2,
                    { symbol: anon, parent: bar },
                  ),
                  decl(
                    "a.js",
                    "rows",
                    2,
                    {
                      symbol: "a.js//anonymous/rows/variable",
                      declKind: "variable",
                      parent: anon,
                    },
                  ),
                ],
              },
            },
            { root },
            {
              gitMap: {
                commits: {
                  [sha]: {
                    author: "t",
                    at: "2024-01-02T00:00:00Z",
                    message: "GRAPH-12",
                  },
                },
                blame: {},
                decl_lines: {},
                sha_points: {
                  [sha]: [
                    { file: "a.js", symbol: anon },
                    { file: "a.js", symbol: "a.js//anonymous/rows/variable" },
                  ],
                },
              },
              issueMap: {
                issues: {
                  "GRAPH-12": {
                    id: "GRAPH-12",
                    title: "bar",
                    status: "done",
                    url: "mock://12",
                  },
                },
                commit_issue: { [sha]: ["GRAPH-12"] },
              },
            },
          );

          return findCard(src, { issue: "GRAPH-12" });
        },
      );

      assert.ok(text.includes("bar"), text);
      assert.equal(text.includes("rows"), false);
      assert.equal(text.includes("anonymous"), false);
    });

    it("a keyword name stays while it is within FIND_ANON", async () => {
      const host = "a.js///foo/function";
      const sha = "f".repeat(40);

      const kept = decl(
        "a.js",
        "keepGRAPH-12",
        3,
        {
          symbol: "a.js//foo/keepGRAPH-12/parameter",
          declKind: "parameter",
          parent: host,
        },
      );

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        {
          "a.js": {
            facts: [
              decl(
                "a.js",
                "foo",
                1,
                { symbol: host },
              ),
              decl(
                "a.js",
                "file",
                2,
                {
                  symbol: "a.js//foo/file/parameter",
                  declKind: "parameter",
                  parent: host,
                },
              ),
              kept,
            ],
          },
        },
        { root: "/proj" },
        {
          gitMap: {
            commits: {},
            blame: {},
            decl_lines: {},
            sha_points: {
              [sha]: [
                { file: "a.js", symbol: "a.js//foo/file/parameter" },
                { file: "a.js", symbol: kept.symbol },
              ],
            },
          },
          issueMap: {
            issues: {
              "GRAPH-12": {
                id: "GRAPH-12",
                title: "foo",
                status: "done",
                url: "mock://12",
              },
            },
            commit_issue: { [sha]: ["GRAPH-12"] },
          },
        },
      );

      setCardLimits(src, { FIND_ANON: 2 });

      const text = await findCard(src, { issue: "GRAPH-12" });

      assert.ok(text.includes("keepGRAPH-12"), text);
      assert.equal(text.includes("decl file"), false);
    });

    it("keyword names collapse once they pass FIND_ANON", async () => {
      const host = "a.js///foo/function";
      const sha = "a".repeat(40);

      const params = [1, 2, 3].map((line) =>
        decl(
          "a.js",
          `p${line}GRAPH-12`,
          line + 1,
          {
            symbol: `a.js//foo/p${line}GRAPH-12/parameter`,
            declKind: "parameter",
            parent: host,
          },
        ),
      );

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        {
          "a.js": {
            facts: [
              decl(
                "a.js",
                "foo",
                1,
                { symbol: host },
              ),
              ...params,
            ],
          },
        },
        { root: "/proj" },
        {
          gitMap: {
            commits: {},
            blame: {},
            decl_lines: {},
            sha_points: {
              [sha]: params.map((item) => ({
                file: "a.js",
                symbol: item.symbol,
              })),
            },
          },
          issueMap: {
            issues: {
              "GRAPH-12": {
                id: "GRAPH-12",
                title: "foo",
                status: "done",
                url: "mock://12",
              },
            },
            commit_issue: { [sha]: ["GRAPH-12"] },
          },
        },
      );

      setCardLimits(src, { FIND_ANON: 2 });

      const text = await findCard(src, { issue: "GRAPH-12" });

      assert.ok(text.includes("foo"), text);
      assert.equal(text.includes("p1GRAPH-12"), false);
    });

    it("a span slot lifts to the function that owns it", async () => {
      const bare = "a.js//anonymous/anonymous/function";
      const bar = "a.js///bar/function";
      const other = "a.js///other/function";
      const rows = "a.js//anonymous/rows/variable";
      const sha = "b".repeat(40);

      const src = graphFromMaps(
        { "a.js": file("a.js") },
        {
          "a.js": {
            facts: [
              decl(
                "a.js",
                "other",
                9,
                { symbol: other, span_start: 90 },
              ),
              decl(
                "a.js",
                "anonymous",
                9,
                {
                  symbol: `${bare}/80`,
                  parent: other,
                  span_start: 80,
                },
              ),
              decl(
                "a.js",
                "bar",
                1,
                { symbol: bar, span_start: 0 },
              ),
              decl(
                "a.js",
                "anonymous",
                2,
                {
                  symbol: `${bare}/10`,
                  parent: bar,
                  span_start: 10,
                },
              ),
              decl(
                "a.js",
                "rows",
                3,
                {
                  symbol: rows,
                  declKind: "variable",
                  parent: bare,
                  span_start: 30,
                },
              ),
            ],
          },
        },
        { root: "/proj" },
        {
          gitMap: {
            commits: {},
            blame: {},
            decl_lines: {},
            sha_points: { [sha]: [{ file: "a.js", symbol: rows }] },
          },
          issueMap: {
            issues: {
              "GRAPH-12": {
                id: "GRAPH-12",
                title: "bar",
                status: "done",
                url: "mock://12",
              },
            },
            commit_issue: { [sha]: ["GRAPH-12"] },
          },
        },
      );

      const text = await findCard(src, { issue: "GRAPH-12" });

      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("rows"),
        false,
        text,
      );

      assert.equal(
        text.includes("other"),
        false,
        text,
      );

      assert.equal(
        text.includes("anonymous"),
        false,
        text,
      );
    });

    it("q without chunks is no-semantic", async () => {
      const text = await findCard(sample(), { q: "reject empty" });

      assert.equal(text, "no-semantic");
    });

    it("sha prints the commit line", async () => {
      const text = await findCard(sampleGit(), { sha: GIT_SHA });

      assert.ok(
        text.includes("t  2024-01-02  foo: reject empty GRAPH-12"),
        text,
      );

      assert.equal(nextCount(text, "find"), 0);
    });
  });
});
