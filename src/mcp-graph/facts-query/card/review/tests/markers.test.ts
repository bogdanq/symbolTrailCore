import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { reviewCard } from "../index.ts";
import { graphFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";
import { commit } from "./fixture.ts";

describe("card review markers", () => {
  it("two calls in one outside file print that file once", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-same-file-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          absPath: bPath,
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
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
              name: "foo",
              symbol: "b.js//y/foo/call",
              line: 3,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });

      assert.ok(
        text.includes("foo a.js:1:17\n b.js\n  2:1 3:1 call foo"),
        text,
      );

      assert.ok(!text.includes("b.js:2"), text);
      assert.ok(!text.includes("b.js:3"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("two calls under one parent drop the repeated name", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-parent-calls-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, "function bar() {\n  foo();\n  foo();\n}\n");
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");
    const bar = "b.js///bar/function";

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js", { absPath: bPath }),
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
          ],
        },
        "b.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: bar,
              line: 1,
              declKind: "function",
              signature: "function bar()",
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/bar//foo/call",
              line: 2,
              parent: bar,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/bar//foo/call2",
              line: 3,
              parent: bar,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });

      assert.ok(
        text.includes("  bar:1:10\n   2:3 foo();\n   3:3 foo();"),
        text,
      );

      assert.ok(!text.includes("call foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("names on one line join from the left column", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-merge-order-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, "function bar() {\n  slice.doors;\n}\n");
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");
    const bar = "b.js///bar/function";
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js", { absPath: bPath }),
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
          ],
        },
        "b.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: bar,
              line: 1,
              declKind: "function",
              signature: "function bar()",
            },
            {
              role: "ref",
              name: "doors",
              symbol: "b.js/bar//doors/ref",
              line: 2,
              parent: bar,
              origin,
            },
            {
              role: "ref",
              name: "slice",
              symbol: "b.js/bar//slice/ref",
              line: 2,
              parent: bar,
              origin,
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });
      assert.ok(text.includes("2:3 slice.doors"), text);
      assert.doesNotMatch(text, /^\s*\d+:\d+ doors slice(?:\s|$)/m);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("sites of one file sit under their parent with a one-line snippet", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-parent-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");

    fs.writeFileSync(
      bPath,
      "function bar() {\n  foo();\n}\nfunction baz() {\n  return foo;\n}\n",
    );

    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js", { absPath: bPath }),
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
          ],
        },
        "b.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "b.js///bar/function",
              line: 1,
              declKind: "function",
              signature: "function bar()",
            },
            {
              role: "decl",
              name: "baz",
              symbol: "b.js///baz/function",
              line: 4,
              declKind: "function",
              signature: "function baz()",
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/bar//foo/call",
              line: 2,
              parent: "b.js///bar/function",
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
            {
              role: "ref",
              name: "foo",
              symbol: "b.js/baz//foo/ref",
              line: 5,
              access: "read",
              parent: "b.js///baz/function",
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });

      assert.ok(
        text.includes(
          [
            "foo a.js:1:17",
            " b.js",
            "  bar:1:10",
            "   2:3 call foo foo();",
            "",
            "  baz:4:10",
            "   5:10 read foo return foo;",
          ].join("\n"),
        ),
        text,
      );
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
