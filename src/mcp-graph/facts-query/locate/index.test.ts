import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { graphQuery, resolveQuery } from "../index.ts";
import { spanToLineRange } from "../../../code-index/git";
import { graphFromMaps } from "../../load";
import { file, sample } from "../fixtures.ts";

describe("graph", () => {
  it("symbol without file unique export lands on defining file", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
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
            },
          ],
        },
      },
      { root: "/proj" },
    );
    const env = graphQuery(g, { symbol: "foo" });
    assert.equal(env.error, undefined);
    assert.equal(env.of?.file, "a.js");
  });

  it("symbol without file falls back to decls when no export", () => {
    const g = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "local",
              symbol: "a.js///local/function",
              line: 3,
              declKind: "function",
            },
          ],
        },
      },
      { root: "/proj" },
    );
    const env = graphQuery(g, { symbol: "local" });
    assert.equal(env.error, undefined);
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "local");
    assert.equal(env.of?.line, 3);
  });

  it("symbol without file and many origins returns why + hits", () => {
    const env = graphQuery(sample(), { symbol: "foo" });
    assert.equal(env.error, "Несколько origin одного имени — укажи file");
    assert.ok((env.hits ?? []).length >= 2);
    assert.ok(env.hits?.some((h) => h.file === "a.js"));
    assert.ok(env.hits?.some((h) => h.file === "c.js"));
    assert.ok(env.why);
  });
});

describe("file impact / view file / cursor", () => {
  it("file+line without symbol picks the decl at that line", () => {
    const env = graphQuery(sample(), { file: "a.js", line: 1 });
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.ok(env.sites.some((s) => s.file === "b.js" && s.role === "call"));
  });

  it("file+line on type Foo prefers the type over function Foo", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: { Foo: { file: "a.js", line: 1 } },
          in: [{ from: "b.js", kind: "import", specifiers: ["Foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["Foo"] }],
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "Foo",
              symbol: "a.js///Foo/function",
              line: 1,
              declKind: "function",
              signature: "function Foo()",
            },
            {
              role: "decl",
              name: "Foo",
              symbol: "a.js///Foo/type",
              line: 1,
              declKind: "type",
              signature: "type Foo =",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "type",
              name: "Foo",
              symbol: "b.js///Foo/type",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///Foo/type" },
              likely: "imported",
            },
            {
              role: "call",
              name: "Foo",
              symbol: "b.js/main//Foo/call",
              line: 4,
              inFunction: "main",
              origin: { file: "a.js", symbol: "a.js///Foo/function" },
              likely: "imported",
            },
          ],
        },
      },
      { root: "/proj" },
    );
    const onType = graphQuery(g, { file: "a.js", symbol: "Foo", line: 1 });
    assert.equal(onType.of?.name, "Foo");
    assert.equal(onType.of?.role, "decl");
    assert.equal(onType.of?.line, 1);
    assert.equal(onType.of?.symbol, "a.js///Foo/type");
    assert.ok(onType.sites.some((s) => s.file === "b.js" && s.role === "type"));
    assert.ok(!onType.sites.some((s) => s.role === "call"));

    const noSymbol = graphQuery(g, { file: "a.js", line: 1 });
    assert.equal(noSymbol.of?.symbol, "a.js///Foo/type");
    assert.equal(noSymbol.why, undefined);
    assert.equal(noSymbol.hits, undefined);

    const noLine = graphQuery(g, { file: "a.js", symbol: "Foo" });
    assert.equal(noLine.of?.symbol, "a.js///Foo/function");
  });

  it("file+symbol without line and two non-callable x returns why + hits", () => {
    const g = graphFromMaps(
      {
        "a.ts": file("a.ts", {
          exports: { x: { file: "a.ts", line: 2 } },
        }),
      },
      {
        "a.ts": {
          facts: [
            {
              role: "decl",
              name: "Foo",
              symbol: "a.ts///Foo/type",
              line: 1,
              declKind: "type",
            },
            {
              role: "decl",
              name: "x",
              symbol: "a.ts/Foo//x/variable",
              line: 1,
              declKind: "variable",
              parent: "a.ts///Foo/type",
            },
            {
              role: "decl",
              name: "x",
              symbol: "a.ts///x/variable",
              line: 2,
              declKind: "variable",
            },
          ],
        },
      },
      { root: "/proj" },
    );
    const env = graphQuery(g, { file: "a.ts", symbol: "x" });
    assert.equal(env.why?.reason, "no-edge");
    assert.match(env.error ?? "", /укажи line/);
    assert.equal(env.sites.length, 0);
    assert.equal(env.hits?.length, 2);
    assert.ok(env.hits?.some((h) => h.symbol === "a.ts/Foo//x/variable"));
    assert.ok(env.hits?.some((h) => h.symbol === "a.ts///x/variable"));

    const atLine = graphQuery(g, { file: "a.ts", symbol: "x", line: 2 });
    assert.equal(atLine.why, undefined);
    assert.equal(atLine.of?.symbol, "a.ts///x/variable");
  });

  it("file+line with several decls returns why + hits", () => {
    const g = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 2,
              declKind: "function",
            },
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 2,
              declKind: "function",
            },
          ],
        },
      },
      { root: "/proj" },
    );
    const env = graphQuery(g, { file: "a.js", line: 2 });
    assert.ok((env.hits ?? []).length >= 2);
    assert.ok(env.hits?.some((h) => h.name === "foo"));
    assert.ok(env.hits?.some((h) => h.name === "bar"));
    assert.ok(env.why);
  });

  it("file+line+column picks the closer ident on the same line", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-col-"));
    try {
      const aPath = path.join(root, "a.js");
      const src = "const a = 1; const b = 2;\n";
      fs.writeFileSync(aPath, src);
      const aStart = src.indexOf("a");
      const bStart = src.indexOf("b");
      const g = graphFromMaps(
        { "a.js": file("a.js", { absPath: aPath }) },
        {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "a",
                symbol: "a.js///a/variable",
                line: 1,
                declKind: "variable",
                span_start: aStart,
                span_end: src.indexOf(";"),
              },
              {
                role: "decl",
                name: "b",
                symbol: "a.js///b/variable",
                line: 1,
                declKind: "variable",
                span_start: bStart,
                span_end: src.length,
              },
            ],
          },
        },
        { root },
      );
      const env = graphQuery(g, { file: "a.js", line: 1, column: bStart + 1 });
      assert.equal(env.of?.name, "b");
      assert.equal(env.of?.role, "decl");
      assert.equal(env.of?.line, 1);
      assert.equal(env.why, undefined);
      assert.equal(env.hits, undefined);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("file+line matches span when fact.line differs", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-span-"));
    try {
      const aPath = path.join(root, "a.js");
      const src = "export function foo() {\n  return 1;\n}\n";
      fs.writeFileSync(aPath, src);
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
                span_start: 0,
                span_end: src.length,
              },
            ],
          },
        },
        { root },
      );
      const env = resolveQuery(g, { file: "a.js", line: 2 });
      assert.equal(env.of?.name, "foo");
      assert.equal(env.of?.role, "decl");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("file+line find matches spanToLineRange on a later line after Cyrillic", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-span-cyr-"));
    try {
      const aPath = path.join(root, "a.js");
      const src = 'const msg = "привет";\nexport function foo() {\n  return 1;\n}\n';
      fs.writeFileSync(aPath, src);
      const spanStart = src.indexOf("export function foo");
      const spanEnd = src.length;
      const utf8Index = Buffer.from(src, "utf-8").indexOf(
        Buffer.from("export function foo"),
      );
      assert.ok(utf8Index > spanStart, "Cyrillic shifts UTF-8 bytes vs JS index");
      const range = spanToLineRange(src, spanStart, spanEnd);
      assert.ok(range.lineStart < range.lineEnd);
      const later = range.lineStart + 1;
      assert.ok(later <= range.lineEnd);
      const g = graphFromMaps(
        {
          "a.js": file("a.js", {
            absPath: aPath,
            exports: { foo: { file: "a.js", line: range.lineStart } },
          }),
        },
        {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "foo",
                symbol: "a.js///foo/function",
                line: range.lineStart,
                declKind: "function",
                span_start: spanStart,
                span_end: spanEnd,
              },
            ],
          },
        },
        { root },
      );
      const env = resolveQuery(g, { file: "a.js", line: later });
      assert.equal(env.of?.name, "foo");
      assert.equal(env.of?.role, "decl");
      assert.equal(env.of?.line, range.lineStart);
      assert.ok(later >= range.lineStart && later <= range.lineEnd);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
