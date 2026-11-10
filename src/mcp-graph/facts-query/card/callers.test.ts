import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { callersCard } from "./index.ts";
import { runCardTool } from "../../dispatch.ts";
import { decl, fact, nextCount, project, withFiles } from "./fixture.ts";
import { setCardLimits } from "./shared/limits.ts";

const foo = "a.js///foo/function";
const origin = { file: "a.js", symbol: foo };

function calls(lines: number[], extra: Parameters<typeof fact>[4] = {}) {
  return lines.map((line, index) =>
    fact(
      "b.js",
      "call",
      "foo",
      line,
      {
        symbol: `b.js///foo/call${index}`,
        origin,
        ...extra,
      },
    ),
  );
}

function callersOf(lines: number[], extra: Parameters<typeof fact>[4] = {}) {
  return project({
    "a.js": {
      facts: [
        decl(
          "a.js",
          "foo",
          1,
          { symbol: foo },
        ),
      ],
      exports: ["foo"],
    },
    "b.js": calls(lines, extra),
  });
}

function bareLocations(text: string): number[] {
  return text
    .split("\n")
    .filter((line) => /^\s+\d+(?: \d+)*$/.test(line))
    .flatMap((line) => line.trim().split(" ").map(Number));
}

describe("callers", () => {
  describe("below limit", () => {
    it("full list, no next", () => {
      const src = callersOf([1, 2]);

      setCardLimits(src, { CALLERS_LIST: 3 });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callers"), 0);
      assert.ok(text.includes("b.js"), text);

      assert.deepEqual(
        bareLocations(text),
        [1, 2],
        text,
      );
    });

    it("grouped by file and role", () => {
      const src = callersOf([1, 2]);
      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("b.js  2 call"), text);
      assert.equal(text.includes("call foo"), false);

      assert.deepEqual(
        bareLocations(text),
        [1, 2],
        text,
      );
    });

    it("single site format", () => {
      const text = withFiles({ "b.js": "foo()\n" }, (root, abs) => {
        const src = project(
          {
            "a.js": {
              facts: [
                decl(
                  "a.js",
                  "foo",
                  1,
                  { symbol: foo },
                ),
              ],
              exports: ["foo"],
            },
            "b.js": {
              facts: [
                fact(
                  "b.js",
                  "call",
                  "foo",
                  1,
                  { origin, parent: undefined },
                ),
              ],
              absPath: abs["b.js"],
            },
          },
          root,
        );

        return callersCard(src, { file: "a.js", symbol: "foo" });
      });

      assert.match(text, /b\.js:1:1 call foo/);
    });

    it("likely imported on one site", () => {
      const bar = "b.js///bar/function";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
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
            4,
            {
              parent: bar,
              origin,
              likely: "imported",
            },
          ),
        ],
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("b.js:4 call foo bar:1 likely imported"), text);
    });

    it("likely imported on the parent header", () => {
      const bar = "b.js///bar/function";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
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
            4,
            {
              symbol: "b.js///foo/call1",
              parent: bar,
              origin,
              likely: "imported",
            },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            5,
            {
              symbol: "b.js///foo/call2",
              parent: bar,
              origin,
              likely: "imported",
            },
          ),
        ],
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("bar:1  likely imported"), text);
      assert.match(text, /^b\.js  2 call$/m);

      assert.deepEqual(
        bareLocations(text),
        [4, 5],
        text,
      );
    });

    it("parent with several sites", () => {
      const bar = "b.js///bar/function";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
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
            4,
            {
              symbol: "b.js///foo/call1",
              parent: bar,
              origin,
            },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            5,
            {
              symbol: "b.js///foo/call2",
              parent: bar,
              origin,
            },
          ),
        ],
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.match(text, /^b\.js  2 call\n  bar:1\n/m);

      assert.deepEqual(
        bareLocations(text),
        [4, 5],
        text,
      );

      assert.equal(
        text.split("bar:1").length,
        2,
        text,
      );
    });

    it("mixed roles keep the role and drop the card name", () => {
      const sym = "a.js///foo/variable";
      const from = { file: "a.js", symbol: sym };

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: sym, declKind: "variable" },
            ),
          ],
          exports: ["foo"],
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 3 }],
        },
        "b.js": {
          facts: [
            fact(
              "b.js",
              "ref",
              "foo",
              2,
              { origin: from },
            ),
          ],
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 3 }],
        },
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("read"), text);
      assert.ok(text.includes("import"), text);

      assert.equal(
        text.includes("read foo"),
        false,
        text,
      );

      assert.equal(
        text.includes("import foo"),
        false,
        text,
      );
    });

    it("foreign name stays on the leaf", () => {
      const sym = "a.js///foo/variable";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: sym, declKind: "variable" },
            ),
          ],
          exports: ["foo"],
        },
        "b.js": [
          fact(
            "b.js",
            "ref",
            "bar",
            2,
            { origin: { file: "a.js", symbol: sym } },
          ),
          fact(
            "b.js",
            "ref",
            "bar",
            4,
            {
              symbol: "b.js//bar/ref4",
              origin: { file: "a.js", symbol: sym },
            },
          ),
        ],
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("read foo"),
        false,
        text,
      );
    });

    it("one import drops the card symbol name", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 10 }],
        },
        "b.js": {
          facts: [],
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 10 }],
        },
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      const line = text.split("\n").find((row) => row.includes("b.js"));

      assert.ok(line?.includes("import"), text);

      assert.equal(
        line?.includes("foo"),
        false,
        text,
      );
    });

    it("test section has no call on the line", () => {
      const text = withFiles(
        { "a.test.js": "function anonymous() {\n  foo();\n}\n" },
        (root, abs) => {
          const parent = "a.test.js///anonymous/function";

          const src = project(
            {
              "a.js": {
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: foo },
                  ),
                ],
                exports: ["foo"],
              },
              "a.test.js": {
                tag: "test",
                absPath: abs["a.test.js"],
                facts: [
                  decl(
                    "a.test.js",
                    "anonymous",
                    1,
                    { symbol: parent },
                  ),
                  fact(
                    "a.test.js",
                    "call",
                    "foo",
                    2,
                    {
                      parent,
                      origin,
                      likely: "imported",
                    },
                  ),
                ],
              },
            },
            root,
          );

          return callersCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      const line = text.split("\n").find((row) => row.includes("a.test.js:"));

      assert.ok(text.includes("test  "), text);
      assert.ok(line, text);

      assert.equal(
        line!.includes("call"),
        false,
        line,
      );

      assert.match(line!, /likely imported/);
    });

    it("same snippet collapses to one line", () => {
      const text = withFiles(
        { "b.js": "foo();\nfoo();\nreturn foo(a);\nfoo();\n" },
        (root, abs) => {
          const src = project(
            {
              "a.js": {
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: foo },
                  ),
                ],
                exports: ["foo"],
              },
              "b.js": {
                absPath: abs["b.js"],
                facts: [1, 2, 3, 4].map((line) =>
                  fact(
                    "b.js",
                    "call",
                    "foo",
                    line,
                    {
                      symbol: `b.js///foo/call${line}`,
                      origin,
                    },
                  ),
                ),
              },
            },
            root,
          );

          return callersCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      assert.ok(text.includes("1:1 2:1 4:1  foo();"), text);
      assert.ok(text.includes("3:8  return foo(a);"), text);
    });

    it("two names on one line join from the left column", () => {
      const text = withFiles(
        { "b.js": "const x = slice.doors.map(doorLine);\n" },
        (root, abs) => {
          const sym = "a.js///foo/variable";
          const from = { file: "a.js", symbol: sym };

          const src = project(
            {
              "a.js": {
                facts: [
                  decl(
                    "a.js",
                    "foo",
                    1,
                    { symbol: sym, declKind: "variable" },
                  ),
                ],
                exports: ["foo"],
              },
              "b.js": {
                absPath: abs["b.js"],
                facts: [
                  fact(
                    "b.js",
                    "ref",
                    "doors",
                    1,
                    { origin: from },
                  ),
                  fact(
                    "b.js",
                    "ref",
                    "slice",
                    1,
                    {
                      symbol: "b.js//slice/ref",
                      origin: from,
                    },
                  ),
                ],
              },
            },
            root,
          );

          return callersCard(src, { file: "a.js", symbol: "foo" });
        },
      );

      const hits = text
        .split("\n")
        .filter((line) => line.includes("slice.doors.map"));

      assert.equal(
        hits.length,
        1,
        text,
      );

      assert.ok(hits[0]?.includes("slice.doors"), text);
      assert.equal(text.includes("doors slice"), false);
    });

    it("duplicate sites render once", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            4,
            {
              symbol: "b.js/main//foo/call",
              inFunction: "main",
              origin,
            },
          ),
          fact(
            "b.js",
            "call",
            "foo",
            4,
            {
              symbol: "b.js/main//foo/call2",
              inFunction: "main",
              origin,
            },
          ),
        ],
      });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      const rows = text
        .split("\n")
        .filter((line) => line === "b.js:4 call foo main");

      assert.match(text, /fanIn 1/);
      assert.match(text, /callers 1 · 1 files/);

      assert.equal(
        rows.length,
        1,
        text,
      );
    });

    it("multiline signature stays on the header", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              {
                symbol: foo,
                signature: "function foo(\n  src: QuerySource\n)",
              },
            ),
          ],
          exports: ["foo"],
        },
      });

      const text = callersCard(src, { file: "a.js" });

      const header = text
        .split("\n")
        .find((line) => line.includes("function foo"));

      assert.ok(header?.includes("src: QuerySource"), text);

      assert.equal(
        text.split("\n").some((line) => line.trim() === "src: QuerySource"),
        false,
      );
    });
  });

  describe("at limit", () => {
    it("full list, no next", () => {
      const src = callersOf([1, 2, 3]);

      setCardLimits(src, { CALLERS_LIST: 3 });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callers"), 0);
      assert.match(text, /^b\.js  3 call$/m);

      assert.deepEqual(
        bareLocations(text),
        [1, 2, 3],
        text,
      );
    });
  });

  describe("above limit", () => {
    it("truncated list with one next", () => {
      const src = callersOf([1, 2, 3, 4]);

      setCardLimits(src, { CALLERS_LIST: 3 });

      const text = callersCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "callers"), 1);

      assert.ok(
        text.includes(
          'next callers({ file: "a.js", symbol: "foo", more: "page:',
        ),
        text,
      );

      assert.equal(text.includes("%"), false);
      assert.match(text, /selection .*shown 3 .*remaining 1 .*partial/);

      assert.deepEqual(
        bareLocations(text),
        [1, 2, 3],
        text,
      );
    });

    it("manual more all starts from the beginning without a second next", () => {
      const src = callersOf([1, 2, 3, 4]);

      setCardLimits(src, { CALLERS_LIST: 3 });

      const text = callersCard(src, {
        file: "a.js",
        symbol: "foo",
        more: "all",
      });

      assert.equal(nextCount(text, "callers"), 0);
      assert.equal(text.includes("\nmore "), false);
      assert.match(text, /^b\.js  4 call$/m);

      assert.deepEqual(
        bareLocations(text),
        [1, 2, 3, 4],
        text,
      );
    });

    it("more file returns that file only", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
        "b.js": calls([1, 2]),
        "c.js": [
          fact(
            "c.js",
            "call",
            "foo",
            9,
            { origin },
          ),
        ],
      });

      setCardLimits(src, { CALLERS_LIST: 1 });

      const text = callersCard(src, {
        file: "a.js",
        symbol: "foo",
        more: "b.js",
      });

      assert.equal(nextCount(text, "callers"), 0);
      assert.ok(text.includes("b.js"), text);
      assert.equal(text.includes("c.js"), false);
    });
  });

  describe("file without symbol", () => {
    it("decl list with next on a live export", () => {
      const src = callersOf([2]);
      const text = callersCard(src, { file: "a.js" });

      assert.ok(text.includes("decls"), text);

      assert.ok(
        text.includes('next callers({ file: "a.js", symbol: "foo" })'),
        text,
      );

      assert.equal(text.includes("b.js"), false);
    });

    it("no next when fanIn and testCall are zero", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
            decl(
              "a.js",
              "bar",
              3,
            ),
          ],
          exports: ["foo", "bar"],
        },
        "b.js": calls([2]),
      });

      const text = callersCard(src, { file: "a.js" });

      assert.ok(text.includes("fanIn 0 testCall 0"), text);

      assert.equal(
        text.includes('symbol: "bar"'),
        false,
        text,
      );

      assert.ok(text.includes('symbol: "foo"'), text);
    });

    it("anonymous without a line opens the first decl", async () => {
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
        ],
      });

      const first = await runCardTool(
        src,
        "callers",
        {
          queries: [
            {
              file: "b.js",
              symbol: "anonymous",
            },
          ],
        },
      );

      const opened = await runCardTool(
        src,
        "callers",
        {
          queries: [
            {
              file: "b.js",
              symbol: "anonymous",
              line: 158,
            },
          ],
        },
      );

      assert.ok(String(first).startsWith("anonymous  b.js:127"), String(first));

      assert.ok(
        String(opened).startsWith("anonymous  b.js:158"),
        String(opened),
      );
    });
  });
});
