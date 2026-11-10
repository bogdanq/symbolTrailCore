import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { frameQuery, graphQuery, resolveQuery } from "../index.ts";
import { graphFromMaps } from "../../load";
import { file, sample } from "../fixtures.ts";
import type { FactsMap } from "../../../code-index/fact-graph/index";

describe("graph", () => {
  it("get_definition query is the decl hit", () => {
    const env = resolveQuery(sample(), { file: "a.js", symbol: "foo" });
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.equal(env.of?.line, 1);
    assert.equal(env.of?.signature, "function foo()");
    assert.equal(env.of?.span_start, 0);
    assert.equal(env.of?.span_end, 20);
    assert.deepEqual(env.sites, []);
  });

  it("frame caps at 20 unique file-line-role", () => {
    const facts: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= 25; i++) {
      facts.facts.push({
        role: "call",
        name: "foo",
        symbol: `b.js/main//foo/call`,
        line: i,
        inFunction: "main",
        origin: { file: "a.js", symbol: "a.js///foo/function" },
      });
    }

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
        "b.js": facts,
      },
      { root: "/proj" },
    );

    const env = frameQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(env.sites.length, 20);
    assert.equal(env.truncated, true);
  });

  it("caps 40 unique file-line-role", () => {
    const facts: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= 45; i++) {
      facts.facts.push({
        role: "call",
        name: "foo",
        symbol: `b.js/main//foo/call`,
        line: i,
        inFunction: "main",
        origin: { file: "a.js", symbol: "a.js///foo/function" },
      });
    }

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
        "b.js": facts,
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(env.sites.length, 40);
    assert.equal(env.truncated, true);
  });

  it("page ranks a later call ahead of leading refs when the cap bites", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };
    const facts: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= 40; i++) {
      facts.facts.push({
        role: "ref",
        name: "foo",
        symbol: "b.js/main//foo/ref",
        line: i,
        inFunction: "main",
        origin,
      });
    }

    facts.facts.push({
      role: "call",
      name: "foo",
      symbol: "b.js/main//foo/call",
      line: 41,
      inFunction: "main",
      origin,
    });

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
        "b.js": facts,
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(env.truncated, true);
    assert.equal(env.sites.length, 40);
    assert.equal(env.sites[0]?.role, "call");
    assert.equal(env.sites[0]?.file, "b.js");
    assert.equal(env.sites[0]?.name, "foo");
    assert.equal(env.sites[0]?.line, 41);
    assert.equal(env.sites[1]?.role, "ref");
    assert.equal(env.sites[1]?.file, "b.js");
    assert.equal(env.sites[1]?.line, 1);
    assert.equal(env.sites[39]?.role, "ref");
    assert.equal(env.sites[39]?.line, 39);

    assert.equal(
      env.sites.some((s) => s.role === "ref" && s.line === 40),
      false,
    );

    const explicit = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "page",
    });

    assert.deepEqual(
      explicit.sites.map((s) => [s.file, s.line, s.role, s.name]),
      env.sites.map((s) => [s.file, s.line, s.role, s.name]),
    );

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "summary",
    });

    assert.equal(summary.total, 41);
    assert.equal(summary.sites.length, 0);
    assert.equal(summary.truncated, undefined);
  });

  it("page ranks an external call before an internal call on impact", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
              role: "call",
              name: "foo",
              symbol: "a.js/foo//foo/call",
              line: 2,
              inFunction: "foo",
              origin,
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call",
              line: 4,
              inFunction: "main",
              origin,
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "foo" });

    const calls = env.sites.filter((s) => s.role === "call");

    assert.deepEqual(
      calls.map((s) => [s.file, s.line, s.name]),
      [
        ["b.js", 4, "foo"],
        ["a.js", 2, "foo"],
      ],
    );

    assert.equal("signature" in (calls[0] ?? {}), false);
    assert.equal("signature" in (calls[1] ?? {}), false);
  });

  it("page ranks a more frequent origin.symbol first and keeps equal keys in input order", () => {
    const fooSym = "a.js///foo/function";
    const barSym = "a.js///bar/function";

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: {
            bar: { file: "a.js", line: 2 },
            foo: { file: "a.js", line: 1 },
          },
        }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
              line: 1,
              declKind: "function",
            },
            {
              role: "decl",
              name: "bar",
              symbol: barSym,
              line: 2,
              declKind: "function",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call/rare",
              line: 1,
              origin: { file: "a.js", symbol: barSym },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call/a",
              line: 5,
              origin: { file: "a.js", symbol: fooSym },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call/b",
              line: 3,
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js" });

    assert.deepEqual(
      env.sites
        .filter((s) => s.role === "call")
        .map((s) => [s.file, s.line, s.origin?.symbol]),
      [
        ["b.js", 5, fooSym],
        ["b.js", 3, fooSym],
        ["b.js", 1, barSym],
      ],
    );
  });

  it("format summary counts unique sites before the cap of 40", () => {
    const bCalls = 30;
    const bRefs = 15;
    const cCalls = 10;
    const cRefs = 10;
    const bCount = bCalls + bRefs;
    const cCount = cCalls + cRefs;
    const total = bCount + cCount;

    const use = (
      fileId: string,
      role: "call" | "ref",
      line: number,
      n: number,
    ) => ({
      role,
      name: "foo",
      symbol: `${fileId}/main//foo/${role}/${n}`,
      line,
      inFunction: "main",
      origin: { file: "a.js", symbol: "a.js///foo/function" },
    });

    const bFacts: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= bCalls; i++)
      bFacts.facts.push(
        use(
          "b.js",
          "call",
          i,
          i,
        ),
      );

    bFacts.facts.push(
      use(
        "b.js",
        "call",
        1,
        0,
      ),
    );

    for (let i = 1; i <= bRefs; i++)
      bFacts.facts.push(
        use(
          "b.js",
          "ref",
          bCalls + i,
          i,
        ),
      );

    const cFacts: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= cCalls; i++)
      cFacts.facts.push(
        use(
          "c.js",
          "call",
          i,
          i,
        ),
      );

    for (let i = 1; i <= cRefs; i++)
      cFacts.facts.push(
        use(
          "c.js",
          "ref",
          cCalls + i,
          i,
        ),
      );

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
        "c.js": file("c.js"),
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
        "b.js": bFacts,
        "c.js": cFacts,
      },
      { root: "/proj" },
    );

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "summary",
      include: ["snippet"],
    });

    assert.equal(summary.total, total);
    assert.equal(summary.count, total);
    assert.equal(summary.sites.length, 0);
    assert.equal(summary.truncated, undefined);
    assert.equal(summary.of?.file, "a.js");
    assert.equal(summary.of?.name, "foo");
    assert.equal(summary.of?.role, "decl");

    assert.deepEqual(summary.byFile, [
      { file: "b.js", count: bCount, calls: bCalls },
      { file: "c.js", count: cCount, calls: cCalls },
    ]);

    const page = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(page.sites.length, 40);
    assert.equal(page.count, 40);
    assert.equal(page.truncated, true);
    assert.equal(page.total, undefined);

    const explicit = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "page",
    });

    assert.equal(explicit.sites.length, 40);
    assert.equal(explicit.count, 40);
    assert.equal(explicit.truncated, true);

    assert.deepEqual(
      explicit.sites.map((s) => [s.file, s.line, s.role, s.name]),
      page.sites.map((s) => [s.file, s.line, s.role, s.name]),
    );
  });

  it("two ref on one line (parts.file, parts.lang) both stay in graph sites", () => {
    const extra: FactsMap["x"] = { facts: [] };

    for (let i = 1; i <= 38; i++) {
      extra.facts.push({
        role: "call",
        name: "parts",
        symbol: `b.js/main//parts/call`,
        line: i,
        inFunction: "main",
        origin: { file: "a.js", symbol: "a.js///parts/variable" },
      });
    }

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: { parts: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "parts",
              symbol: "a.js///parts/variable",
              line: 1,
              declKind: "variable",
            },
            {
              role: "ref",
              name: "file",
              symbol: "a.js///file/ref",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///parts/variable" },
            },
            {
              role: "ref",
              name: "lang",
              symbol: "a.js///lang/ref",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///parts/variable" },
            },
            {
              role: "ref",
              name: "id",
              symbol: "a.js///id/ref",
              line: 3,
              origin: { file: "a.js", symbol: "a.js///parts/variable" },
            },
          ],
        },
        "b.js": extra,
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "parts" });
    assert.equal(env.sites.length, 40);
    assert.equal(env.truncated, true);

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "a.js" &&
          s.role === "ref" &&
          s.name === "file" &&
          s.line === 2,
      ),
    );

    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "a.js" &&
          s.role === "ref" &&
          s.name === "lang" &&
          s.line === 2,
      ),
    );
  });

  it("call site keeps args; jsx ref keeps jsxAttr", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
              symbol: "b.js///foo/call",
              line: 1,
              args: ["a"],
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
            {
              role: "ref",
              name: "a",
              symbol: "b.js///a/ref",
              line: 2,
              jsxAttr: "bar",
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const impact = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.deepEqual(impact.sites.find((s) => s.role === "call")?.args, ["a"]);

    assert.equal(
      impact.sites.find((s) => s.role === "call")?.object,
      undefined,
    );

    assert.equal(impact.sites.find((s) => s.role === "call")?.isNew, undefined);
    const inside = graphQuery(g, { file: "b.js", view: "file" });

    assert.equal(
      inside.sites.find((s) => s.role === "ref" && s.name === "a")?.jsxAttr,
      "bar",
    );
  });

  it("call site keeps object and isNew", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: {
            foo: { file: "a.js", line: 1 },
            C: { file: "a.js", line: 2 },
          },
        }),
        "b.js": file("b.js"),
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
            {
              role: "decl",
              name: "C",
              symbol: "a.js///C/class",
              line: 2,
              declKind: "class",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js///foo/call",
              line: 1,
              object: "obj",
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
            {
              role: "call",
              name: "C",
              symbol: "b.js///C/call",
              line: 2,
              isNew: true,
              origin: { file: "a.js", symbol: "a.js///C/class" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const foo = graphQuery(g, { file: "a.js", symbol: "foo" });

    const fooCall = foo.sites.find(
      (s) => s.role === "call" && s.name === "foo",
    );

    assert.equal(fooCall?.object, "obj");
    assert.equal(fooCall?.isNew, undefined);
    const ctor = graphQuery(g, { file: "a.js", symbol: "C" });

    const newCall = ctor.sites.find((s) => s.role === "call" && s.name === "C");

    assert.equal(newCall?.isNew, true);
    assert.equal(newCall?.object, undefined);
  });

  it("include snippet reads the call line", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-query-"));

    try {
      const aPath = path.join(root, "a.js");
      const bPath = path.join(root, "b.js");
      fs.writeFileSync(aPath, "export function foo() {\n  bar();\n}\n");
      fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');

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
              },
            ],
          },
          "b.js": {
            facts: [
              {
                role: "call",
                name: "foo",
                symbol: "b.js///foo/call",
                line: 2,
                origin: { file: "a.js", symbol: "a.js///foo/function" },
              },
            ],
          },
        },
        { root },
      );

      const env = graphQuery(g, {
        file: "a.js",
        symbol: "foo",
        include: ["snippet"],
      });

      const call = env.sites.find((s) => s.role === "call");

      assert.equal(call?.snippet, "foo();");
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("get_definition", () => {
  it("get_definition is resolveQuery: decl foo in a.js", () => {
    const env = resolveQuery(sample(), { file: "a.js", symbol: "foo" });
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.equal(env.of?.line, 1);
    assert.deepEqual(env.sites, []);
  });
});

describe("file impact / view file / cursor", () => {
  it("view file is factsOf a.js", () => {
    const env = graphQuery(sample(), { file: "a.js", view: "file" });

    assert.ok(
      env.sites.some(
        (s) => s.role === "decl" && s.name === "foo" && s.file === "a.js",
      ),
    );

    assert.ok(env.sites.some((s) => s.role === "call" && s.name === "bar"));
    assert.ok(env.sites.some((s) => s.role === "decl" && s.name === "x"));
    assert.ok(!env.sites.some((s) => s.file === "b.js"));
  });
});

describe("hierarchy", () => {
  it("hierarchy: callers in b.js, callees bar() in body of foo; not a cone", () => {
    const g = sample();

    g.factsMap["a.js"].facts.push({
      role: "call",
      name: "baz",
      symbol: "a.js/bar//baz/call",
      line: 8,
      inFunction: "bar",
      parent: "a.js///bar/function",
    });

    const env = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "hierarchy",
    });

    assert.ok(
      env.sites.some(
        (s) => s.file === "b.js" && s.role === "call" && s.name === "foo",
      ),
    );

    const callees = env.callees ?? [];

    assert.ok(
      callees.some(
        (s) =>
          s.name === "bar" &&
          s.file === "a.js" &&
          s.parent === "a.js///foo/function",
      ),
    );

    assert.ok(!callees.some((s) => s.name === "baz"));
    assert.ok(!env.sites.some((s) => s.name === "bar"));
    assert.ok(!callees.some((s) => s.file === "b.js" && s.name === "foo"));
  });

  it("page drops argument refs of hashDirtyIds(fileMap, prev) and keeps another fileMap ref", () => {
    const origin = { file: "a.js", symbol: "a.js///hashDirtyIds/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: { hashDirtyIds: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "hashDirtyIds",
              symbol: "a.js///hashDirtyIds/function",
              line: 1,
              declKind: "function",
              signature: "function hashDirtyIds(fileMap, prev)",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "hashDirtyIds",
              symbol: "b.js///hashDirtyIds/call",
              line: 2,
              args: ["fileMap", "prev"],
              origin,
            },
            {
              role: "ref",
              name: "fileMap",
              symbol: "b.js///fileMap/ref",
              line: 2,
              origin,
            },
            {
              role: "ref",
              name: "prev",
              symbol: "b.js///prev/ref",
              line: 2,
              origin,
            },
            {
              role: "ref",
              name: "fileMap",
              symbol: "b.js///fileMap/ref-other",
              line: 4,
              origin,
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "hashDirtyIds" });

    assert.equal(
      env.sites.some(
        (s) => s.role === "ref" && s.name === "fileMap" && s.line === 2,
      ),
      false,
    );

    assert.equal(
      env.sites.some((s) => s.role === "ref" && s.name === "prev"),
      false,
    );

    assert.ok(
      env.sites.some(
        (s) => s.role === "ref" && s.name === "fileMap" && s.line === 4,
      ),
    );

    const call = env.sites.find(
      (s) => s.role === "call" && s.name === "hashDirtyIds",
    );

    assert.deepEqual(call?.args, ["fileMap", "prev"]);
    assert.equal(env.sites.length, 2);
    assert.equal(env.count, 2);

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "hashDirtyIds",
      format: "summary",
    });

    assert.equal(summary.total, 4);
    assert.equal(summary.count, 4);

    const counts = graphQuery(g, {
      file: "a.js",
      symbol: "hashDirtyIds",
      countsOnly: true,
    });

    assert.equal(counts.sites.length, 0);
    assert.equal(counts.count, 4);
  });

  it("page drops a signature type token before the cap and keeps a type that is not a token", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const tail: FactsMap["x"] = {
      facts: [
        {
          role: "type",
          name: "FileMap",
          symbol: "b.js///FileMap/type",
          line: 1,
          origin,
        },
        {
          role: "type",
          name: "a",
          symbol: "b.js///a/type",
          line: 2,
          origin,
        },
      ],
    };

    for (let line = 3; line <= 41; line++) {
      tail.facts.push({
        role: "ref",
        name: "n",
        symbol: `b.js///n/ref/${line}`,
        line,
        origin,
      });
    }

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
              signature: "function foo(b: FileMap)",
            },
          ],
        },
        "b.js": tail,
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "foo" });

    assert.equal(
      env.sites.some((s) => s.role === "type" && s.name === "FileMap"),
      false,
    );

    assert.ok(
      env.sites.some(
        (s) => s.role === "type" && s.name === "a" && s.line === 2,
      ),
    );

    assert.ok(
      env.sites.some(
        (s) => s.role === "ref" && s.name === "n" && s.line === 41,
      ),
    );

    assert.equal(env.sites.length, 40);
    assert.equal(env.count, 40);

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "summary",
    });

    assert.equal(summary.total, 41);
    assert.equal(summary.count, 41);
  });

  it("filter calls returns only calls and the same query without filter keeps a ref", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
              symbol: "b.js/main//foo/call",
              line: 4,
              inFunction: "main",
              origin,
            },
            {
              role: "ref",
              name: "foo",
              symbol: "b.js/main//foo/ref",
              line: 8,
              inFunction: "main",
              origin,
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const q = { file: "a.js", symbol: "foo" } as const;
    const calls = graphQuery(g, { ...q, filter: "calls" });

    assert.deepEqual(
      calls.sites.map((s) => [s.file, s.line, s.role, s.name]),
      [["b.js", 4, "call", "foo"]],
    );

    assert.equal(
      calls.sites.some((s) => s.role === "ref"),
      false,
    );

    const plain = graphQuery(g, q);

    assert.ok(
      plain.sites.some(
        (s) => s.role === "ref" && s.file === "b.js" && s.line === 8,
      ),
    );

    const summary = graphQuery(g, { ...q, filter: "calls", format: "summary" });
    assert.equal(summary.total, 1);
    assert.equal(summary.count, 1);
    assert.equal(summary.sites.length, 0);
    assert.deepEqual(summary.byFile, [{ file: "b.js", count: 1, calls: 1 }]);
    const plainSummary = graphQuery(g, { ...q, format: "summary" });
    assert.equal(plainSummary.total, 2);

    assert.deepEqual(plainSummary.byFile, [
      { file: "b.js", count: 2, calls: 1 },
    ]);
  });

  it("filter outbound keeps a foreign origin.file and drops a bare call and a call on of.file", () => {
    const fooSym = "a.js///foo/function";
    const bareOrigin = { file: "c.js", symbol: fooSym };
    delete (bareOrigin as { file?: string }).file;

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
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
              symbol: "b.js/main//foo/call/out",
              line: 2,
              origin: { file: "c.js", symbol: fooSym },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call/bare",
              line: 4,
              origin: bareOrigin,
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call/home",
              line: 6,
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const q = { file: "a.js", symbol: "foo" } as const;
    const plain = graphQuery(g, q);

    const bare = plain.sites.find((s) => s.line === 4);

    assert.equal(bare?.role, "call");
    assert.equal(bare?.origin?.symbol, fooSym);
    assert.equal(bare?.origin?.file, undefined);

    const home = plain.sites.find((s) => s.line === 6);

    assert.equal(home?.file, "b.js");
    assert.equal(home?.origin?.file, "a.js");
    const env = graphQuery(g, { ...q, filter: "outbound" });

    assert.deepEqual(
      env.sites.map((s) => [s.file, s.line, s.role, s.origin?.file]),
      [["b.js", 2, "call", "c.js"]],
    );

    const summary = graphQuery(g, {
      ...q,
      filter: "outbound",
      format: "summary",
    });

    assert.equal(summary.total, 1);
    assert.equal(summary.count, 1);
    assert.deepEqual(summary.byFile, [{ file: "b.js", count: 1, calls: 1 }]);
  });

  it("filter outbound ranks S above T by a call the filter removed", () => {
    const fooSym = "a.js///foo/function";
    const barSym = "a.js///bar/function";

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: {
            bar: { file: "a.js", line: 2 },
            foo: { file: "a.js", line: 1 },
          },
        }),
        "b.js": file("b.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: barSym,
              line: 2,
              declKind: "function",
            },
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
              line: 1,
              declKind: "function",
            },
            {
              role: "call",
              name: "foo",
              symbol: "a.js/foo//foo/call",
              line: 3,
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "bar",
              symbol: "b.js/main//bar/call",
              line: 1,
              origin: { file: "b.js", symbol: barSym },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call",
              line: 5,
              origin: { file: "b.js", symbol: fooSym },
            },
            {
              role: "ref",
              name: "foo",
              symbol: "b.js/main//foo/ref",
              line: 7,
              origin: { file: "b.js", symbol: fooSym },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const calls = graphQuery(g, { file: "a.js", filter: "calls" });

    assert.equal(
      calls.sites.some((s) => s.role === "ref"),
      false,
    );

    assert.ok(
      calls.sites.some(
        (s) => s.file === "a.js" && s.line === 3 && s.origin?.symbol === fooSym,
      ),
    );

    assert.deepEqual(
      calls.sites.map((s) => [s.file, s.line, s.origin?.symbol]),
      [
        ["b.js", 5, fooSym],
        ["b.js", 1, barSym],
        ["a.js", 3, fooSym],
      ],
    );

    const outbound = graphQuery(g, { file: "a.js", filter: "outbound" });

    assert.equal(
      outbound.sites.some((s) => s.file === "a.js" && s.line === 3),
      false,
    );

    assert.deepEqual(
      outbound.sites.map((s) => [s.file, s.line, s.role, s.origin?.symbol]),
      [
        ["b.js", 5, "call", fooSym],
        ["b.js", 1, "call", barSym],
      ],
    );
  });

  it("sitesFile keeps sites of that file and leaves the decl point on file", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
        "c.js": file("c.js"),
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
              role: "decl",
              name: "bar",
              symbol: "b.js///bar/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call",
              line: 4,
              inFunction: "main",
              origin,
            },
          ],
        },
        "c.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "c.js/main//foo/call",
              line: 2,
              inFunction: "main",
              origin,
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "impact",
      sitesFile: "b.js",
    });

    assert.equal(env.error, undefined);
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.ok(env.sites.length > 0);
    assert.ok(env.sites.every((s) => s.file === "b.js"));
    assert.ok(env.sites.some((s) => s.role === "call" && s.line === 4));

    assert.equal(
      env.sites.some((s) => s.file === "c.js"),
      false,
    );

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "impact",
      sitesFile: "b.js",
      format: "summary",
    });

    assert.equal(summary.error, undefined);
    assert.equal(summary.of?.file, "a.js");
    assert.equal(summary.total, 2);

    assert.deepEqual(summary.byFile, [
      { file: "b.js", count: 1, calls: 1 },
      { file: "c.js", count: 1, calls: 1 },
    ]);
  });

  it("mention puts the bar call first and does not promote foo via args or a bar ref", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
              role: "ref",
              name: "bar",
              symbol: "b.js///bar/ref",
              line: 1,
              origin,
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call",
              line: 2,
              args: ["bar"],
              origin,
            },
            {
              role: "call",
              name: "bar",
              symbol: "b.js/main//bar/call",
              line: 3,
              origin,
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const rows = (env: {
      sites: { role: string; name: string; line?: number }[];
    }) => env.sites.map((s) => [s.role, s.name, s.line]);

    const plain = graphQuery(g, { file: "a.js", symbol: "foo" });

    assert.deepEqual(rows(plain), [
      ["call", "foo", 2],
      ["call", "bar", 3],
      ["ref", "bar", 1],
    ]);

    const empty = graphQuery(g, { file: "a.js", symbol: "foo", mention: [] });
    assert.deepEqual(rows(empty), rows(plain));

    const mentioned = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      mention: ["bar"],
    });

    assert.deepEqual(rows(mentioned), [
      ["call", "bar", 3],
      ["call", "foo", 2],
      ["ref", "bar", 1],
    ]);
  });

  it("cursor returns the next slice and keeps a ref the first page call would drop", () => {
    const origin = { file: "a.js", symbol: "a.js///foo/function" };
    const calls: FactsMap["x"]["facts"] = [];

    for (let line = 1; line <= 41; line++) {
      calls.push({
        role: "call",
        name: "foo",
        symbol: `b.js/main//foo/call/${line}`,
        line,
        inFunction: "main",
        ...(line === 1 ? { args: ["bar"] } : {}),
        origin,
      });
    }

    calls.push({
      role: "ref",
      name: "bar",
      symbol: "b.js///bar/ref",
      line: 1,
      origin,
    });

    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js"),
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
        "b.js": { facts: calls },
      },
      { root: "/proj" },
    );

    const rows = (env: {
      sites: { role: string; name: string; line?: number }[];
    }) => env.sites.map((s) => [s.role, s.name, s.line]);

    const page = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(page.sites.length, 40);
    assert.equal(page.truncated, true);
    assert.equal(page.cursor, 40);

    assert.equal(
      page.sites.some((s) => s.role === "ref"),
      false,
    );

    const again = graphQuery(g, { file: "a.js", symbol: "foo", cursor: 0 });
    assert.deepEqual(rows(again), rows(page));
    const negative = graphQuery(g, { file: "a.js", symbol: "foo", cursor: -4 });
    assert.deepEqual(rows(negative), rows(page));
    assert.equal(negative.cursor, 40);

    const fraction = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      cursor: 1.5,
    });

    assert.deepEqual(rows(fraction), rows(page));
    const rest = graphQuery(g, { file: "a.js", symbol: "foo", cursor: 40 });
    assert.equal(rest.truncated, undefined);
    assert.equal(rest.cursor, undefined);

    assert.deepEqual(rows(rest), [
      ["call", "foo", 41],
      ["ref", "bar", 1],
    ]);

    const summary = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "summary",
      cursor: 40,
      mention: ["bar"],
    });

    assert.equal(summary.total, 42);
    assert.equal(summary.sites.length, 0);
    assert.equal(summary.truncated, undefined);
    assert.equal(summary.cursor, undefined);
  });
});

describe("format skeleton", () => {
  it("view file returns decl headers and drops ref and call", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-skeleton-"));

    try {
      const aPath = path.join(root, "a.js");

      fs.writeFileSync(
        aPath,
        "export function foo() {\n  return bar;\n  baz();\n}\n",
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
                role: "ref",
                name: "bar",
                symbol: "a.js/foo//bar/ref",
                line: 2,
                inFunction: "foo",
              },
              {
                role: "call",
                name: "baz",
                symbol: "a.js/foo//baz/call",
                line: 3,
                inFunction: "foo",
              },
            ],
          },
        },
        { root },
      );

      const env = graphQuery(g, {
        file: "a.js",
        view: "file",
        format: "skeleton",
        include: ["snippet"],
      });

      assert.deepEqual(env.decls, [
        { name: "foo", line: 1, signature: "function foo()" },
      ]);

      assert.deepEqual(env.sites, []);
      assert.equal(env.count, 1);
      assert.equal(env.of?.file, "a.js");
      assert.equal(env.of?.role, "file");
      assert.equal(JSON.stringify(env).includes("snippet"), false);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("impact with skeleton does not turn callers into decls", () => {
    const env = graphQuery(sample(), {
      file: "a.js",
      symbol: "foo",
      view: "impact",
      format: "skeleton",
    });

    assert.deepEqual(env.sites, []);
    assert.equal(env.count, 0);
    assert.equal(env.decls?.length ?? 0, 0);
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "foo");
    assert.equal(env.of?.role, "decl");
    assert.equal(env.total, undefined);
    assert.equal(env.truncated, undefined);
  });
});

describe("format boundary", () => {
  const fooSym = "a.js///foo/function";

  function boundaryGraph(signature: string) {
    return graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "b.js": file("b.js", { exports: { bar: { file: "b.js", line: 1 } } }),
        "c.js": file("c.js"),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
              line: 1,
              declKind: "function",
              signature,
            },
            {
              role: "call",
              name: "bar",
              symbol: "a.js/foo//bar/call",
              line: 2,
              inFunction: "foo",
              parent: fooSym,
              origin: { file: "b.js", symbol: "b.js///bar/function" },
            },
            {
              role: "call",
              name: "local",
              symbol: "a.js/foo//local/call",
              line: 3,
              inFunction: "foo",
              parent: fooSym,
              origin: { file: "a.js", symbol: "a.js///local/function" },
            },
          ],
        },
        "c.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "c.js/main//foo/call",
              line: 1,
              inFunction: "main",
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
      },
      { root: "/proj" },
    );
  }

  it("returnText is the signature suffix and sites are outbound body calls", () => {
    const g = boundaryGraph("function foo(a: number): string");

    const env = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      format: "boundary",
    });

    assert.equal(env.of?.signature, "function foo(a: number): string");
    assert.equal(env.of?.returnText, ": string");

    assert.equal(
      env.sites.some(
        (s) =>
          s.role === "call" && s.name === "bar" && s.origin?.file === "b.js",
      ),
      true,
    );

    assert.equal(
      env.sites.some((s) => s.name === "local"),
      false,
    );

    assert.equal(
      env.sites.some((s) => s.file === "c.js"),
      false,
    );

    const asImpact = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "impact",
      format: "boundary",
    });

    assert.equal(asImpact.of?.signature, "function foo(a: number): string");
    assert.equal(asImpact.of?.returnText, ": string");

    assert.equal(
      asImpact.sites.some((s) => s.role === "call" && s.name === "bar"),
      true,
    );

    assert.equal(
      asImpact.sites.some((s) => s.name === "local"),
      false,
    );

    assert.equal(
      asImpact.sites.some((s) => s.file === "c.js"),
      false,
    );
  });

  it("signature function foo() omits returnText", () => {
    const env = graphQuery(boundaryGraph("function foo()"), {
      file: "a.js",
      symbol: "foo",
      format: "boundary",
    });

    assert.equal(env.of?.signature, "function foo()");
    assert.equal(env.of?.returnText, undefined);
    // @ts-ignore
    assert.equal(Object.hasOwn(env.of ?? {}, "returnText"), false);
  });
});

describe("format metric", () => {
  const fooSym = "a.js///foo/function";

  function metricGraph(absPath: string) {
    return graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
        "b.js": file("b.js"),
        "a.test.js": file("a.test.js", { tag: "test" }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: fooSym,
              line: 1,
              declKind: "function",
              signature: "function foo()",
            },
            {
              role: "call",
              name: "bar",
              symbol: "a.js/foo//bar/call",
              line: 2,
              inFunction: "foo",
              parent: fooSym,
              origin: { file: "b.js", symbol: "b.js///bar/function" },
            },
            {
              role: "call",
              name: "local",
              symbol: "a.js/foo//local/call",
              line: 3,
              inFunction: "foo",
              parent: fooSym,
              origin: { file: "a.js", symbol: "a.js///local/function" },
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js/main//foo/call",
              line: 2,
              inFunction: "main",
              origin: { file: "a.js", symbol: fooSym },
            },
            {
              role: "call",
              name: "foo",
              symbol: "b.js/other//foo/call",
              line: 4,
              inFunction: "other",
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
        "a.test.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "a.test.js//x/foo/call",
              line: 1,
              inFunction: "x",
              origin: { file: "a.js", symbol: fooSym },
            },
          ],
        },
      },
      { root: "/proj" },
    );
  }

  it("counts callers including test files and body calls, with empty sites", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-metric-"));
    const aPath = path.join(root, "a.js");

    fs.writeFileSync(
      aPath,
      "export function foo() {\n  bar();\n  local();\n}\n",
    );

    try {
      const g = metricGraph(aPath);

      const env = graphQuery(g, {
        file: "a.js",
        symbol: "foo",
        format: "metric",
        include: ["snippet"],
      });

      assert.deepEqual(env.metric, {
        fanIn: 3,
        fanOut: 2,
        testCall: 1,
        fragilityCallers: 2,
      });

      assert.deepEqual(Object.keys(env.metric ?? {}).sort(), [
        "fanIn",
        "fanOut",
        "fragilityCallers",
        "testCall",
      ]);

      assert.deepEqual(env.sites, []);
      assert.equal(env.count, 0);
      assert.equal(env.total, undefined);
      assert.equal("total" in env, false);
      assert.equal(env.of?.file, "a.js");
      assert.equal(env.of?.name, "foo");
      assert.equal(env.of?.role, "decl");
      assert.equal(env.of?.snippet, undefined);
      assert.equal(env.truncated, undefined);
      assert.equal(JSON.stringify(env).includes("bar();"), false);

      const page = graphQuery(g, { file: "a.js", symbol: "foo" });

      assert.equal(
        page.sites.some((s) => s.file === "a.test.js"),
        false,
      );

      assert.equal(
        page.sites.filter((s) => s.role === "call" && s.file === "b.js").length,
        2,
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
