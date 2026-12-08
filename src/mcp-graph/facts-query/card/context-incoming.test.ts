import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileCard } from "./context/file.ts";
import { contextCard } from "./context/index.ts";
import { runCardTool } from "../../dispatch.ts";
import { decl, fact, project, withFiles } from "./fixture.ts";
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

function incomingFixture(
  lines: number[],
  extra: Parameters<typeof fact>[4] = {},
) {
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
    .flatMap(
      (line) =>
        /^\s+(\d+(?: \d+)*) call foo\b/
          .exec(line)?.[1]
          ?.split(" ")
          .map(Number) ?? [],
    );
}

describe("context incoming", () => {
  describe("below limit", () => {
    it("full list, no page", () => {
      const src = incomingFixture([1, 2]);

      setCardLimits(src, { CONTEXT_INCOMING_LIST: 3 });

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.equal((text.match(/^(?:next|page) context\(/gm) ?? []).length, 0);
      assert.ok(text.includes("b.js"), text);

      assert.deepEqual(
        bareLocations(text),
        [1, 2],
        text,
      );
    });

    it("grouped by file and role", () => {
      const src = incomingFixture([1, 2]);

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.match(text, /^ b\.js\n  1 2 call foo$/m);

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

        return contextCard(src, {
          direction: "incoming",
          file: "a.js",
          symbol: "foo",
        });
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.ok(
        text.includes("b.js:4 call foo · likely imported · bar:1"),
        text,
      );
    });

    it("likely imported on grouped call locations", () => {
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.match(
        text,
        /^ b\.js\n  bar:1\n   4 5 call foo · likely imported$/m,
      );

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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.match(text, /^ b\.js\n  bar:1\n/m);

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

    it("mixed roles retain each location and role name", () => {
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.match(text, /^ b\.js\n  2 read foo\n  3 import foo$/m);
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("read foo"),
        false,
        text,
      );
    });

    it("one import keeps the file, coordinate and symbol name", () => {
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.match(text, /^ b\.js:10 import foo$/m);
    });

    it("test section identifies the call and its likely relation", () => {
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

          return contextCard(src, {
            direction: "incoming",
            file: "a.js",
            symbol: "foo",
          });
        },
      );

      assert.match(
        text,
        /^ test 1 call\n  a\.test\.js:2:3 call foo · likely imported/m,
      );
    });

    it("preserves packed calls and includes all four source lines", () => {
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

          return contextCard(src, {
            direction: "incoming",
            file: "a.js",
            symbol: "foo",
          });
        },
      );

      assert.match(text, /^  1:1 2:1 3:8 4:1 call foo$/m);

      assert.match(
        text,
        /^\[SOURCE\] b\.js\n1 foo\(\);\n2 foo\(\);\n3 return foo\(a\);\n4 foo\(\);$/m,
      );
    });

    it("different names on one line preserve their own columns", () => {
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

          return contextCard(src, {
            direction: "incoming",
            file: "a.js",
            symbol: "foo",
          });
        },
      );

      assert.match(
        text,
        /^  1:17 read doors const x = slice\.doors\.map\(doorLine\);$/m,
      );

      assert.match(
        text,
        /^  1:11 read slice const x = slice\.doors\.map\(doorLine\);$/m,
      );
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

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      const rows = text
        .split("\n")
        .filter((line) => line.trim() === "b.js:4 call foo · main");

      assert.match(text, /fanIn=1/);
      assert.match(text, /incoming 1 files=1/);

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

      const text = fileCard(src, { file: "a.js" });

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
    it("full list, no page", () => {
      const src = incomingFixture([1, 2, 3]);

      setCardLimits(src, { CONTEXT_INCOMING_LIST: 3 });

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
      });

      assert.equal((text.match(/^(?:next|page) context\(/gm) ?? []).length, 0);
      assert.match(text, /^ b\.js\n  1 2 3 call foo$/m);

      assert.deepEqual(
        bareLocations(text),
        [1, 2, 3],
        text,
      );
    });
  });

  describe("above limit", () => {
    it("truncated list with one page", async () => {
      const src = incomingFixture([1, 2, 3, 4]);

      setCardLimits(src, { CONTEXT_INCOMING_LIST: 3 });

      const text = await runCardTool(
        src,
        "context",
        {
          queries: [{ file: "a.js", symbol: "foo", direction: "incoming" }],
        },
      );

      assert.equal((text.match(/^page context\(/gm) ?? []).length, 1);

      assert.ok(
        text.includes(
          'page context({ queries: [{ direction: "incoming", file: "a.js", symbol: "foo", more: "page:',
        ),
        text,
      );

      assert.equal(text.includes("%"), false);
      assert.match(text, /^selection 0\+3\/4 partial/m);

      assert.deepEqual(
        bareLocations(text),
        [1, 2, 3],
        text,
      );
    });

    it("manual more all starts from the beginning without a second page", () => {
      const src = incomingFixture([1, 2, 3, 4]);

      setCardLimits(src, { CONTEXT_INCOMING_LIST: 3 });

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
        more: "all",
      });

      assert.equal((text.match(/^(?:next|page) context\(/gm) ?? []).length, 0);
      assert.equal(text.includes("\nmore "), false);
      assert.match(text, /^ b\.js\n  1 2 3 4 call foo$/m);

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

      setCardLimits(src, { CONTEXT_INCOMING_LIST: 1 });

      const text = contextCard(src, {
        direction: "incoming",
        file: "a.js",
        symbol: "foo",
        more: "b.js",
      });

      assert.equal((text.match(/^(?:next|page) context\(/gm) ?? []).length, 0);
      assert.ok(text.includes("b.js"), text);
      assert.equal(text.includes("c.js"), false);
    });
  });

  describe("file without symbol", () => {
    it("decl list with an open context link on an export", () => {
      const src = incomingFixture([2]);
      const text = fileCard(src, { file: "a.js" });

      assert.ok(text.includes("decls"), text);

      assert.ok(
        text.includes(
          'open context({ queries: [{ file: "a.js", symbol: "foo", direction: "incoming" }] })',
        ),
        text,
      );

      assert.equal(text.includes("b.js"), false);
    });

    it("lists exports without uses without emitting consumer links", () => {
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

      const text = fileCard(src, { file: "a.js" });

      assert.ok(text.includes("fanIn=0 testCall=0"), text);

      assert.match(
        text,
        /bar.*fanIn=0 testCall=0/,
        text,
      );

      assert.doesNotMatch(
        text,
        /open context.*symbol: "bar"/,
        text,
      );

      assert.match(
        text,
        /open context.*symbol: "foo"/,
        text,
      );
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
        "context",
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
        "context",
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

      assert.ok(
        String(first).startsWith("context anonymous b.js:127"),
        String(first),
      );

      assert.ok(
        String(opened).startsWith("context anonymous b.js:158"),
        String(opened),
      );
    });
  });
});
