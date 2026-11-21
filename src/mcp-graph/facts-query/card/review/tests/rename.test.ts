import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { reviewCard } from "../index.ts";
import { graphFromMaps, indexFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";
import { commit, symbolsOf, callerGraph, plainReview } from "./fixture.ts";

describe("card review rename and deletion", () => {
  it("deleted function keeps the outside call and the import", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-deleted-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "\n");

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

      assert.ok(text.includes("-export function foo() {"), text);
      assert.ok(text.includes("call foo"), text);
      assert.ok(text.includes("import foo"), text);
      assert.ok(symbols.includes("foo"), symbols.join(","));
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("deleted function on the new side is still queried and keeps the import", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-deleted-new-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "export function bar() {\n  return 1;\n}\n");

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: {
            foo: { file: "a.js", line: 1 },
            bar: { file: "a.js", line: 1 },
          },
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
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 1,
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
          ],
        },
      },
      { root: tmp },
    );

    try {
      const { text, symbols } = symbolsOf(() =>
        reviewCard(g, { files: ["a.js"] }),
      );

      assert.ok(symbols.includes("foo"), symbols.join(","));
      assert.ok(text.includes("-export function foo() {"), text);
      assert.ok(text.includes("call foo"), text);
      assert.ok(text.includes("import foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rebuilt rename keeps the old import, the bound call, and the unbound test call", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-renamed-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    const cPath = path.join(tmp, "c.js");
    const dPath = path.join(tmp, "d.js");
    const testPath = path.join(tmp, "a.test.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    fs.writeFileSync(cPath, "foo();\n");
    fs.writeFileSync(dPath, "bar();\n");
    fs.writeFileSync(testPath, "foo();\n");
    commit(tmp);
    fs.writeFileSync(aPath, "export function bar() {\n  return 1;\n}\n");

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { bar: { file: "a.js", line: 1 } },
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          absPath: bPath,
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "c.js": file("c.js", { absPath: cPath }),
        "d.js": file("d.js", { absPath: dPath }),
        "a.test.js": file("a.test.js", { absPath: testPath, tag: "test" }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 1,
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
          ],
        },
        "c.js": {
          facts: [
            { role: "call", name: "foo", symbol: "c.js///foo/call", line: 1 },
          ],
        },
        "d.js": {
          facts: [
            {
              role: "call",
              name: "bar",
              symbol: "d.js//x/bar/call",
              line: 1,
              origin: { file: "a.js", symbol: "a.js///bar/function" },
            },
          ],
        },
        "a.test.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "a.test.js///foo/call",
              line: 1,
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js", "c.js"] });
      assert.ok(text.includes("-export function foo() {"), text);
      assert.ok(text.includes("+export function bar() {"), text);
      assert.ok(text.includes("d.js:1:1 call bar"), text);
      assert.ok(text.includes("import foo"), text);

      assert.ok(
        text.includes("b.js:2:1 call foo") || text.includes("2:1 call foo"),
        text,
      );

      assert.ok(text.includes("a.test.js:1:1 call foo"), text);
      assert.ok(text.includes("c.js no-diff"), text);
      assert.ok(!text.includes("c.js:1:1 call foo"), text);
      assert.ok(!/^ c\.js$/m.test(text), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rebuilt rename with repo lists the other snapshot import and the unbound call", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-cpa-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, "bar();\n");
    commit(tmp);
    fs.writeFileSync(aPath, "export function bar() {\n  return 1;\n}\n");

    const meta = {
      root: tmp,
      roots: [
        { name: "nodejs", path: tmp },
        { name: "cpa", path: "/cpa" },
      ],
    };

    const nodejs = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { bar: { file: "a.js", line: 1 } },
          in: [
            {
              from: "App.tsx",
              kind: "import",
              specifiers: ["bar"],
              line: 21,
              repo: "cpa",
            },
          ],
        }),
        "b.js": file("b.js", { absPath: bPath }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 1,
              declKind: "function",
              signature: "function bar()",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "bar",
              symbol: "b.js//x/bar/call",
              line: 1,
              origin: { file: "a.js", symbol: "a.js///bar/function" },
            },
          ],
        },
      },
      meta,
      { repo: "nodejs" },
    );

    const cpa = graphFromMaps(
      {
        "App.tsx": file("App.tsx", { absPath: "/cpa/App.tsx" }),
      },
      {
        "App.tsx": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "App.tsx///foo/call",
              line: 41,
            },
          ],
        },
      },
      meta,
      { repo: "cpa" },
    );

    try {
      const text = reviewCard(indexFromMaps([nodejs, cpa], meta), {
        files: ["a.js"],
        repo: "nodejs",
      });

      const cpaText = text.split("\nrepo cpa\n")[1]!;
      const blocks = cpaText.split(/\n\n(?= uses target \d)/);

      const bar = blocks.find((b) => b.includes(" uses target 1"));

      const foo = blocks.find((b) => b.startsWith(" uses target 2"));

      assert.ok(bar?.includes("App.tsx:21 import bar"), text);

      assert.match(
        text,
        /repo nodejs\n bar a\.js:1:17 \[target 1\]\n  b\.js:1:1 call bar/,
      );

      assert.ok(foo?.includes("App.tsx:41 call foo"), text);
      assert.ok(!foo?.includes("b.js"), foo!);

      assert.equal(
        (text.match(/^repo nodejs$/gm) ?? []).length,
        1,
        text,
      );

      assert.equal(
        (text.match(/^ foo a\.js:1 \[target 2\]$/gm) ?? []).length,
        1,
        text,
      );

      assert.doesNotMatch(cpaText, /^ +.*\brepo nodejs\b/m);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("local rename does not search the old local name", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-local-gone-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");

    fs.writeFileSync(
      aPath,
      "export function foo() {\n  const n = 1;\n  return n;\n}\n",
    );

    fs.writeFileSync(bPath, "n();\n");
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
            {
              role: "decl",
              name: "m",
              symbol: "a.js//foo/m/variable",
              line: 2,
              declKind: "variable",
              parent: "a.js///foo/function",
            },
          ],
        },
        "b.js": {
          facts: [
            { role: "call", name: "n", symbol: "b.js///n/call", line: 1 },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });
      assert.ok(text.includes("-  const n = 1;"), text);
      assert.ok(text.includes("+  const m = 1;"), text);
      assert.ok(!text.includes("call n"), text);
      assert.ok(!text.includes("n  a.js:"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rename already outside the index keeps the diff without a caller marker", () => {
    const { tmp, text } = plainReview(
      "renamed.js",
      "export function foo() {\n  return 1;\n}\n",
      "export function bar() {\n  return 1;\n}\n",
      "bar",
      1,
    );

    try {
      assert.ok(text.includes("-export function foo() {"), text);
      assert.ok(text.includes("+export function bar() {"), text);
      assert.ok(!text.includes("-foo delete"), text);
      assert.ok(!text.includes("foo renamed.js:"), text);
      assert.ok(!text.includes("bar renamed.js:"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
