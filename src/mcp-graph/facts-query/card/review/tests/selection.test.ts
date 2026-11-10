import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { reviewCard } from "../index.ts";
import { graphFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";
import { commit, symbolsOf, callerGraph, plainReview } from "./fixture.ts";

describe("card review selection", () => {
  it("two hunks of one foo stay in the diff and query the graph once", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-hunks-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");

    const source = (a: number, h: number) => {
      const mid = Array.from({ length: 12 }, (_, i) => `  const p${i} = ${i};`);

      return [
        "export function foo() {",
        `  const a = ${a};`,
        ...mid,
        `  const h = ${h};`,
        "  return a + h;",
        "}",
        "",
      ].join("\n");
    };

    fs.writeFileSync(aPath, source(1, 1));
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, source(2, 9));

    try {
      const { text, symbols } = symbolsOf(() =>
        reviewCard(
          callerGraph(
            tmp,
            aPath,
            bPath,
            1,
          ),
          { files: ["a.js"] },
        ),
      );

      assert.ok((text.match(/^@@ /gm) ?? []).length >= 2, text);
      assert.ok(text.includes("-  const a = 1;"), text);
      assert.ok(text.includes("+  const a = 2;"), text);
      assert.ok(text.includes("-  const h = 1;"), text);
      assert.ok(text.includes("+  const h = 9;"), text);

      assert.equal(
        (text.match(/^foo  a\.js:/gm) ?? []).length,
        1,
        text,
      );

      assert.ok(text.includes("foo  a.js:1"), text);
      assert.ok(text.includes("b.js:2:1 call foo"), text);
      assert.ok(!text.includes("import foo"), text);
      assert.deepEqual(symbols, ["foo"]);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("local rename inside foo with no outside call keeps both diff lines and no marker", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-local-"));
    const aPath = path.join(tmp, "a.js");

    fs.writeFileSync(
      aPath,
      "export function foo() {\n  const n = 1;\n  return n;\n}\n",
    );

    commit(tmp);

    fs.writeFileSync(
      aPath,
      "export function foo() {\n  const m = 1;\n  return m;\n}\n",
    );

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
              signature: "function foo()",
            },
            {
              role: "decl",
              name: "n",
              symbol: "a.js//foo/n/variable",
              line: 2,
              declKind: "variable",
              parent: "a.js///foo/function",
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const { text, symbols } = symbolsOf(() =>
        reviewCard(g, { files: ["a.js"] }),
      );

      assert.ok(text.includes("-  const n = 1;"), text);
      assert.ok(text.includes("+  const m = 1;"), text);
      assert.ok(text.includes("-  return n;"), text);
      assert.ok(text.includes("+  return m;"), text);
      assert.ok(!text.includes("foo  a.js:"), text);
      assert.ok(!text.includes("n  a.js:"), text);
      assert.ok(!/^\s+\S+:\d+ /m.test(text), text);
      assert.deepEqual(symbols, ["foo"]);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("body edit keeps the diff line and the outside call", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-body-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");

    try {
      const text = reviewCard(
        callerGraph(
          tmp,
          aPath,
          bPath,
          1,
        ),
        { files: ["a.js"] },
      );

      assert.ok(text.includes("diff --git a/a.js b/a.js"), text);
      assert.ok(text.includes("-  return 1;"), text);
      assert.ok(text.includes("+  return 2;"), text);
      assert.ok(text.includes("b.js:2:1 call foo"), text);
      assert.ok(!text.includes("import foo"), text);
      assert.ok(text.includes("foo  a.js:1"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("signature lines stay inside the diff, not a second pair above the marker", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-sig-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo(a) {\n  return a ?? 1;\n}\n");

    try {
      const text = reviewCard(
        callerGraph(
          tmp,
          aPath,
          bPath,
          1,
        ),
        { files: ["a.js"] },
      );

      assert.equal(
        text.split("-export function foo() {").length - 1,
        1,
        text,
      );

      assert.equal(
        text.split("+export function foo(a) {").length - 1,
        1,
        text,
      );

      assert.ok(!text.includes("- export function foo()"), text);
      assert.ok(!text.includes("+ export function foo(a)"), text);
      assert.ok(!text.includes("external"), text);
      assert.ok(!text.includes("signature"), text);
      assert.ok(!text.includes("delete"), text);
      const diffAt = text.indexOf("-export function foo() {");
      const markerAt = text.indexOf("foo  a.js:1");
      assert.ok(diffAt >= 0 && markerAt > diffAt, text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("stale index maps @@ -10 +40 to foo at line 10, not bar", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-old-side-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");

    const pad = (mark: string, n: number) =>
      Array.from({ length: n }, (_, i) => `// ${mark} ${i}`);

    const head = [
      ...pad("pad", 9),
      "export function foo() {",
      "  return 1;",
      "}",
      ...pad("mid", 27),
      "export function bar() {",
      "  return 2;",
      "}",
    ];

    fs.writeFileSync(aPath, `${head.join("\n")}\n`);

    fs.writeFileSync(
      bPath,
      'import { foo, bar } from "./a.js";\nfoo();\nbar();\n',
    );

    commit(tmp);
    const next = [...pad("top", 30), ...head];
    next[39] = "export function foo(a) {";
    fs.writeFileSync(aPath, `${next.join("\n")}\n`);

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: {
            foo: { file: "a.js", line: 10 },
            bar: { file: "a.js", line: 40 },
          },
          in: [
            {
              from: "b.js",
              kind: "import",
              specifiers: ["foo", "bar"],
              line: 1,
            },
          ],
        }),
        "b.js": file("b.js", {
          absPath: bPath,
          out: [{ to: "a.js", kind: "import", specifiers: ["foo", "bar"] }],
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 10,
              declKind: "function",
              signature: "function foo()",
            },
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 40,
              declKind: "function",
              signature: "function bar()",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js//x/foo/call",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
            {
              role: "call",
              name: "bar",
              symbol: "b.js//x/bar/call",
              line: 3,
              origin: { file: "a.js", symbol: "a.js///bar/function" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });
      assert.ok(text.includes("foo  a.js:10"), text);
      assert.ok(!text.includes("bar  a.js"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("import hunk without a decl keeps the diff and no caller marker", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-import-"));
    const aPath = path.join(tmp, "a.js");

    const head = [
      'import { x } from "./b.js";',
      ...Array.from({ length: 9 }, (_, i) => `// pad ${i}`),
      "export function foo() {",
      "  return x;",
      "}",
    ];

    fs.writeFileSync(aPath, `${head.join("\n")}\n`);
    commit(tmp);
    const next = [...head];
    next[0] = 'import { y } from "./b.js";';
    fs.writeFileSync(aPath, `${next.join("\n")}\n`);

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 11 } },
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 11,
              declKind: "function",
              signature: "function foo()",
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const { text, symbols } = symbolsOf(() =>
        reviewCard(g, { files: ["a.js"] }),
      );

      assert.ok(text.includes('-import { x } from "./b.js";'), text);
      assert.ok(text.includes('+import { y } from "./b.js";'), text);
      assert.ok(!text.includes("foo  a.js:"), text);
      assert.deepEqual(symbols, []);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("hunk keeps the unchanged function line above the body edit", () => {
    const { tmp, text } = plainReview(
      "a.js",
      'import { x } from "./b.js";\nexport function foo() {\n  return 1;\n}\n',
      'import { x } from "./b.js";\nexport function foo() {\n  return 2;\n}\n',
      "foo",
      2,
    );

    try {
      assert.ok(text.includes("-  return 1;"), text);
      assert.ok(text.includes("+  return 2;"), text);
      assert.ok(/^ export function foo/m.test(text), text);
      assert.ok(/^ import /m.test(text), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("keyword already outside the index keeps the diff without a caller marker", () => {
    const { tmp, text } = plainReview(
      "keyword.js",
      "export function foo() {\n  return 1;\n}\n",
      "export function foo() {\n  db.drop();\n  return 1;\n}\n",
      "foo",
      1,
    );

    try {
      assert.ok(text.includes("db.drop()"), text);
      assert.ok(!text.includes("foo  keyword.js:"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("comment already outside the index keeps the diff without a caller marker", () => {
    const { tmp, text } = plainReview(
      "comment.js",
      "export function foo() {\n  return 1;\n}\n",
      "/** db.drop() */\nexport function foo() {\n  return 2;\n}\n",
      "foo",
      2,
    );

    try {
      assert.ok(text.includes("/** db.drop() */"), text);
      assert.ok(text.includes("-  return 1;"), text);
      assert.ok(text.includes("+  return 2;"), text);
      assert.ok(!text.includes("foo  comment.js:"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
