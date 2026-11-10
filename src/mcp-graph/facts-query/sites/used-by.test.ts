import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { graphQuery, usesQuery } from "../index.ts";
import { graphFromMaps } from "../../load";
import { file, sample, sampleTestTag } from "../fixtures.ts";
import type { FactsMap } from "../../../code-index/fact-graph/index";
import type { FileMap } from "../../types";

describe("graph", () => {
  it("sites are call/ref/import of the name", () => {
    const env = graphQuery(sample(), { file: "a.js", symbol: "foo" });
    assert.equal(env.error, undefined);
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.equal(env.of?.line, 1);
    assert.ok(!("index" in env));

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.line === 4,
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "ref" && s.line === 5,
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "import" && s.name === "foo",
      ),
    );

    assert.ok(!env.sites.some((s) => s.role === "decl"));

    const call = env.sites.find((s) => s.file === "b.js" && s.role === "call");

    assert.deepEqual(call?.origin, {
      file: "a.js",
      symbol: "a.js///foo/function",
    });

    assert.equal(call?.likely, "imported");

    const ref = env.sites.find((s) => s.file === "b.js" && s.role === "ref");

    assert.equal(ref?.access, "read");
  });

  it("sites of a type decl are role type, not call", () => {
    const fileMap: FileMap = {
      "a.ts": file("a.ts", {
        exports: { Foo: { file: "a.ts", line: 1 } },
        in: [{ from: "b.ts", kind: "import", specifiers: ["Foo"], line: 1 }],
      }),
      "b.ts": file("b.ts", {
        out: [{ to: "a.ts", kind: "import", specifiers: ["Foo"] }],
      }),
    };

    const factsMap: FactsMap = {
      "a.ts": {
        facts: [
          {
            role: "decl",
            name: "Foo",
            symbol: "a.ts///Foo/type",
            line: 1,
            declKind: "type",
            signature: "type Foo =",
            span_start: 0,
            span_end: 20,
          },
        ],
      },
      "b.ts": {
        facts: [
          {
            role: "type",
            name: "Foo",
            symbol: "b.ts///Foo/type",
            line: 2,
            origin: { file: "a.ts", symbol: "a.ts///Foo/type" },
            likely: "imported",
          },
        ],
      },
    };

    const env = graphQuery(
      graphFromMaps(
        fileMap,
        factsMap,
        { root: "/proj" },
      ),
      {
        file: "a.ts",
        symbol: "Foo",
      },
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.ts" && s.role === "type" && s.line === 2,
      ),
    );

    assert.ok(!env.sites.some((s) => s.role === "call"));
  });

  it("graph of type Foo includes ref x whose origin is the field decl", () => {
    const fileMap: FileMap = {
      "a.ts": file("a.ts", {
        exports: { Foo: { file: "a.ts", line: 1 } },
      }),
      "b.ts": file("b.ts"),
    };

    const factsMap: FactsMap = {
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
        ],
      },
      "b.ts": {
        facts: [
          {
            role: "type",
            name: "Foo",
            symbol: "b.ts///Foo/type",
            line: 2,
            origin: { file: "a.ts", symbol: "a.ts///Foo/type" },
          },
          {
            role: "ref",
            name: "x",
            symbol: "b.ts///x/ref",
            line: 4,
            origin: { file: "a.ts", symbol: "a.ts/Foo//x/variable" },
          },
        ],
      },
    };

    const env = graphQuery(
      graphFromMaps(
        fileMap,
        factsMap,
        { root: "/proj" },
      ),
      {
        file: "a.ts",
        symbol: "Foo",
      },
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.ts" && s.role === "type" && s.name === "Foo",
      ),
    );

    const xRef = env.sites.find(
      (s) => s.file === "b.ts" && s.role === "ref" && s.name === "x",
    );

    assert.ok(xRef, "ref x in b.ts");

    assert.deepEqual(xRef?.origin, {
      file: "a.ts",
      symbol: "a.ts/Foo//x/variable",
    });

    assert.ok(!env.sites.some((s) => s.role === "call"));
  });

  it("graph of type Foo includes call of bar(): Foo without obj.x", () => {
    const fileMap: FileMap = {
      "a.js": file("a.js", {
        exports: { Foo: { file: "a.js", line: 1 } },
      }),
      "b.js": file("b.js"),
    };

    const factsMap: FactsMap = {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "Foo",
            symbol: "a.js///Foo/type",
            line: 1,
            declKind: "type",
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
            signature: "function bar(): Foo",
          },
          {
            role: "type",
            name: "Foo",
            symbol: "b.js/bar//Foo/type",
            line: 1,
            parent: "b.js///bar/function",
            origin: { file: "a.js", symbol: "a.js///Foo/type" },
          },
          {
            role: "call",
            name: "bar",
            symbol: "b.js///bar/call",
            line: 3,
            origin: { file: "b.js", symbol: "b.js///bar/function" },
          },
        ],
      },
    };

    const env = graphQuery(
      graphFromMaps(
        fileMap,
        factsMap,
        { root: "/proj" },
      ),
      {
        file: "a.js",
        symbol: "Foo",
      },
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "type" && s.name === "Foo",
      ),
    );

    const barCall = env.sites.find(
      (s) => s.file === "b.js" && s.role === "call" && s.name === "bar",
    );

    assert.ok(barCall, "call bar in b.js");

    assert.deepEqual(barCall?.origin, {
      file: "b.js",
      symbol: "b.js///bar/function",
    });

    assert.ok(!env.sites.some((s) => s.name === "x"));

    const fileImpact = graphQuery(
      graphFromMaps(
        fileMap,
        factsMap,
        { root: "/proj" },
      ),
      {
        file: "a.js",
      },
    );

    assert.ok(
      fileImpact.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.name === "bar",
      ),
    );

    assert.ok(
      fileImpact.sites.some(
        (s) => s.file === "b.js" && s.role === "type" && s.name === "Foo",
      ),
    );
  });

  it("graph of foo includes refs of a binding whose span contains foo", () => {
    const code = [
      "export function foo() {}",
      "const fx = useUnit(foo)",
      "onClick={fx}",
      "function app() { foo() }",
      "app()",
      "const a = 1; useUnit(foo)",
      "a()",
      "",
    ].join("\n");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "binding-hop-"));
    const abs = path.join(dir, "a.js");
    fs.writeFileSync(abs, code);

    const span = (text: string) => {
      const start = code.indexOf(text);

      return { span_start: start, span_end: start + text.length };
    };

    try {
      const fileMap: FileMap = {
        "a.js": file("a.js", {
          absPath: abs,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
      };

      const fooSym = "a.js///foo/function";
      const fxSym = "a.js///fx/variable";
      const appSym = "a.js///app/function";
      const aSym = "a.js///a/variable";

      const factsMap: FactsMap = {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
              line: 1,
              declKind: "function",
              ...span("function foo() {}"),
            },
            {
              role: "decl",
              name: "fx",
              symbol: fxSym,
              line: 2,
              declKind: "variable",
              ...span("fx = useUnit(foo)"),
            },
            {
              role: "ref",
              name: "foo",
              symbol: "a.js///foo/ref",
              line: 2,
              origin: { file: "a.js", symbol: fooSym },
            },
            {
              role: "ref",
              name: "fx",
              symbol: "a.js///fx/ref",
              line: 3,
              jsxAttr: "onClick",
              origin: { file: "a.js", symbol: fxSym },
            },
            {
              role: "decl",
              name: "app",
              symbol: appSym,
              line: 4,
              declKind: "function",
              ...span("function app() { foo() }"),
            },
            {
              role: "call",
              name: "foo",
              symbol: "a.js///foo/call",
              line: 4,
              origin: { file: "a.js", symbol: fooSym },
            },
            {
              role: "call",
              name: "app",
              symbol: "a.js///app/call",
              line: 5,
              origin: { file: "a.js", symbol: appSym },
            },
            {
              role: "decl",
              name: "a",
              symbol: aSym,
              line: 6,
              declKind: "variable",
              ...span("a = 1"),
            },
            {
              role: "ref",
              name: "foo",
              symbol: "a.js//a/foo/ref",
              line: 6,
              origin: { file: "a.js", symbol: fooSym },
            },
            {
              role: "call",
              name: "a",
              symbol: "a.js///a/call",
              line: 7,
              origin: { file: "a.js", symbol: aSym },
            },
          ],
        },
      };

      const env = graphQuery(
        graphFromMaps(
          fileMap,
          factsMap,
          { root: dir },
        ),
        {
          file: "a.js",
          symbol: "foo",
        },
      );

      const click = env.sites.find((s) => s.role === "ref" && s.name === "fx");

      assert.ok(click, "ref fx");
      assert.equal(click?.jsxAttr, "onClick");
      assert.equal(click?.line, 3);
      assert.deepEqual(click?.origin, { file: "a.js", symbol: fxSym });

      assert.ok(
        env.sites.some(
          (s) => s.role === "ref" && s.name === "foo" && s.line === 2,
        ),
      );

      assert.ok(!env.sites.some((s) => s.name === "app"));
      assert.ok(!env.sites.some((s) => s.role === "call" && s.name === "a"));
    }

    finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sites match origin.symbol, not a homonym name", () => {
    const env = graphQuery(sample(), { file: "a.js", symbol: "foo" });

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.line === 4,
      ),
    );

    assert.ok(!env.sites.some((s) => s.file === "c.js" && s.role === "call"));
  });

  it("uses is call/ref whose parent === of.symbol", () => {
    const env = usesQuery(sample(), { file: "a.js", symbol: "foo" });
    assert.equal(env.sites.length, 1);
    assert.equal(env.sites[0].name, "bar");
    assert.equal(env.sites[0].file, "a.js");
    assert.equal(env.sites[0].parent, "a.js///foo/function");
    assert.ok(!env.sites.some((s) => s.role === "decl"));

    const viaView = graphQuery(sample(), {
      file: "a.js",
      symbol: "foo",
      view: "depends",
    });

    assert.deepEqual(viaView.sites, env.sites);
  });

  it("import site line is the specifier name line", () => {
    const g = graphFromMaps(
      {
        "leaf.js": file("leaf.js", {
          exports: {
            foo: { file: "leaf.js", line: 1 },
            bar: { file: "leaf.js", line: 2 },
          },
          in: [
            {
              from: "app.js",
              kind: "import",
              specifiers: ["foo", "bar"],
              line: 1,
              nameLine: { foo: 2, bar: 3 },
            },
          ],
        }),
        "app.js": file("app.js"),
      },
      {
        "leaf.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "leaf.js///foo/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "decl",
              name: "bar",
              symbol: "leaf.js///bar/function",
              line: 2,
              declKind: "function",
            },
          ],
        },
      },
    );

    const foo = graphQuery(g, {
      file: "leaf.js",
      symbol: "foo",
      view: "import",
    });

    assert.equal(foo.sites[0]?.line, 2);
    assert.equal(foo.sites[0]?.name, "foo");

    const bar = graphQuery(g, {
      file: "leaf.js",
      symbol: "bar",
      view: "import",
    });

    assert.equal(bar.sites[0]?.line, 3);
    assert.equal(bar.sites[0]?.name, "bar");
  });

  it("bare package call site shows the lib card", () => {
    const g = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "a.js///foo/call",
              line: 2,
              lib: { pkg: "left", name: "foo" },
            },
            {
              role: "call",
              name: "find",
              symbol: "a.js///find/call",
              line: 3,
              object: "items",
            },
          ],
        },
      },
      { root: "" },
      {
        libs: [
          {
            pkg: "left",
            name: "foo",
            signature: "export function foo(n: number): number",
          },
        ],
      },
    );

    const env = graphQuery(g, { file: "a.js", view: "file" });

    const foo = env.sites.find((s) => s.name === "foo");

    assert.deepEqual(foo?.lib, {
      pkg: "left",
      name: "foo",
      signature: "export function foo(n: number): number",
    });

    const find = env.sites.find((s) => s.name === "find");

    assert.equal(find?.lib, undefined);
  });

  it("hierarchy callee shows the lib card", () => {
    const g = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "run",
              symbol: "a.js///run/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "call",
              name: "foo",
              symbol: "a.js///run/foo/call",
              line: 2,
              parent: "a.js///run/function",
              lib: { pkg: "left", name: "foo" },
            },
          ],
        },
      },
      { root: "" },
      {
        libs: [
          {
            pkg: "left",
            name: "foo",
            signature: "export function foo(n: number): number",
          },
        ],
      },
    );

    const env = graphQuery(g, {
      file: "a.js",
      symbol: "run",
      view: "hierarchy",
    });

    const foo = env.callees?.find((s) => s.name === "foo");

    assert.deepEqual(foo?.lib, {
      pkg: "left",
      name: "foo",
      signature: "export function foo(n: number): number",
    });
  });

  it("two overloads of one package call keep their own signature", () => {
    const numberSig = "export function foo(n: number): number";
    const stringSig = "export function foo(s: string): string";

    const g = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "a.js///foo/call",
              line: 2,
              lib: { pkg: "left", name: "foo", i: 0 },
            },
            {
              role: "call",
              name: "foo",
              symbol: "a.js//2/foo/call",
              line: 3,
              lib: { pkg: "left", name: "foo", i: 1 },
            },
          ],
        },
      },
      { root: "" },
      {
        libs: [
          { pkg: "left", name: "foo", signature: numberSig },
          { pkg: "left", name: "foo", signature: stringSig },
        ],
      },
    );

    const env = graphQuery(g, { file: "a.js", view: "file" });

    const sites = env.sites.filter((s) => s.name === "foo");

    assert.deepEqual(sites[0]?.lib, {
      pkg: "left",
      name: "foo",
      signature: numberSig,
    });

    assert.deepEqual(sites[1]?.lib, {
      pkg: "left",
      name: "foo",
      signature: stringSig,
    });
  });

  it("view import is file-map in", () => {
    const env = graphQuery(sample(), {
      file: "a.js",
      symbol: "foo",
      view: "import",
    });

    assert.deepEqual(env.files, ["b.js"]);
    assert.equal(env.sites[0].role, "import");
    assert.equal(env.sites[0].name, "foo");
    assert.equal(env.sites[0].line, 1);
  });

  it("view import hides test importers unless include test", async () => {
    const g = await sampleTestTag();
    const hidden = graphQuery(g, { file: "a.js", view: "import" });

    assert.ok(
      hidden.sites.some((s) => s.file === "b.js" && s.role === "import"),
    );

    assert.ok(hidden.sites.every((s) => s.file !== "a.test.js"));

    const shown = graphQuery(g, {
      file: "a.js",
      view: "import",
      include: ["test"],
    });

    assert.ok(
      shown.sites.some((s) => s.file === "a.test.js" && s.role === "import"),
    );
  });
});

describe("unused / implementations", () => {
  it("method decl sites include subclass super.meth by origin.symbol", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { C: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "C",
              symbol: "a.js///C/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "meth",
              symbol: "a.js/C//meth/method",
              line: 2,
              declKind: "method",
              inClass: "C",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "decl",
              name: "D",
              symbol: "b.js///D/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "meth",
              symbol: "b.js/D//meth/method",
              line: 2,
              declKind: "method",
              inClass: "D",
            },
            {
              role: "call",
              name: "meth",
              symbol: "b.js/D/meth/meth/call",
              line: 3,
              inFunction: "meth",
              inClass: "D",
              object: "super",
              origin: { file: "a.js", symbol: "a.js/C//meth/method" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "meth" });
    assert.equal(env.of?.symbol, "a.js/C//meth/method");

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "b.js" &&
          s.role === "call" &&
          s.name === "meth" &&
          s.line === 3,
      ),
    );

    assert.ok(!env.sites.some((s) => s.role === "decl"));
  });

  it("method decl sites include subclass override decl and super.meth", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { C: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
        "c.js": file("c.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "C",
              symbol: "a.js///C/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "meth",
              symbol: "a.js/C//meth/method",
              line: 2,
              declKind: "method",
              inClass: "C",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "decl",
              name: "D",
              symbol: "b.js///D/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "meth",
              symbol: "b.js/D//meth/method",
              line: 2,
              declKind: "method",
              inClass: "D",
              overrides: "a.js/C//meth/method",
            },
            {
              role: "call",
              name: "meth",
              symbol: "b.js/D/meth/meth/call",
              line: 3,
              inFunction: "meth",
              inClass: "D",
              object: "super",
              origin: { file: "a.js", symbol: "a.js/C//meth/method" },
            },
          ],
        },
        "c.js": {
          facts: [
            {
              role: "decl",
              name: "E",
              symbol: "c.js///E/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "meth",
              symbol: "c.js/E//meth/method",
              line: 2,
              declKind: "method",
              inClass: "E",
              overrides: "b.js/D//meth/method",
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "meth" });
    assert.equal(env.of?.symbol, "a.js/C//meth/method");

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "b.js" &&
          s.role === "decl" &&
          s.name === "meth" &&
          s.symbol === "b.js/D//meth/method",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "b.js" &&
          s.role === "call" &&
          s.name === "meth" &&
          s.line === 3,
      ),
    );

    assert.ok(!env.sites.some((s) => s.symbol === "c.js/E//meth/method"));

    const unused = graphQuery(g, {
      file: "a.js",
      symbol: "meth",
      view: "unused",
    });

    assert.ok((unused.count ?? 0) > 0);
    assert.ok((unused.counts?.prod ?? 0) > 0);

    assert.ok(
      unused.sites.some(
        (s) => s.role === "decl" && s.symbol === "b.js/D//meth/method",
      ),
    );

    const catalog = graphQuery(g, { file: "a.js", view: "unused" });

    assert.equal(
      catalog.hits?.some((h) => h.symbol === "a.js/C//meth/method"),
      false,
    );
  });
});

describe("file impact / view file / cursor", () => {
  it("graph file without symbol is usedBy of exports, not factsOf", () => {
    const env = graphQuery(sample(), { file: "a.js" });
    assert.equal(env.error, undefined);

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.line === 4,
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "import" && s.name === "foo",
      ),
    );

    assert.ok(!env.sites.some((s) => s.name === "x"));
    assert.ok(!env.sites.some((s) => s.role === "decl"));
    const viaImpact = graphQuery(sample(), { file: "a.js", view: "impact" });
    assert.deepEqual(viaImpact.sites, env.sites);
  });

  it("graph files without symbol unions usedBy of each file", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: { foo: { file: "a.js", line: 1 } },
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
        }),
        "c.js": file("c.js", {
          exports: { bar: { file: "c.js", line: 1 } },
          in: [{ from: "d.js", kind: "import", specifiers: ["bar"], line: 1 }],
        }),
        "d.js": file("d.js", {
          out: [{ to: "c.js", kind: "import", specifiers: ["bar"] }],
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
            {
              role: "decl",
              name: "bar",
              symbol: "c.js///bar/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
        "d.js": {
          facts: [
            {
              role: "call",
              name: "bar",
              symbol: "d.js//x/bar/call",
              line: 2,
              origin: { file: "c.js", symbol: "c.js///bar/function" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { files: ["a.js", "c.js"] });
    assert.equal(env.error, undefined);

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.name === "foo",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "import" && s.name === "foo",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "d.js" && s.role === "call" && s.name === "bar",
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.file === "d.js" && s.role === "import" && s.name === "bar",
      ),
    );

    const one = graphQuery(g, { files: ["a.js"] });
    const viaFile = graphQuery(g, { file: "a.js" });
    assert.deepEqual(one.sites, viaFile.sites);
  });
});
