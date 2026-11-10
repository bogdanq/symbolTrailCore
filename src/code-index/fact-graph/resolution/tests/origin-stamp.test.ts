/** origin.symbol: tsc go-to-def, затем SCIP occurrences. Block 1 alias/this.meth не ломаем. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import os from "os";
import path from "path";
import { Checker } from "../../../ts-runtime/sync.ts";
import type { Node as TsNode } from "../../../ts-runtime/ast.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";

function withRoot(
  prefix: string,
  files: Record<string, string>,
  run: (root: string) => void,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));

  try {
    for (const [name, body] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, name), body);
    }

    run(root);
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function factsOf(root: string) {
  const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

  return { fileMap, factsMap: buildFactsMap(fileMap) };
}

function declFoo(factsMap: ReturnType<typeof buildFactsMap>, file = "b.js") {
  return factsMap[file]?.facts.find(
    (f) => f.role === "decl" && f.name === "foo" && f.declKind === "function",
  );
}

describe("origin tsc / SCIP", () => {
  it("SCIP keeps exact-line priority when a nearby occurrence was returned first", () => {
    withRoot(
      "origin-scip-occurrence-order-",
      {
        "a.js": [
          "export function first() {}",
          "export function second() {}",
          "export function caller(value) {",
          "  value.foo();",
          "  value.foo();",
          "}",
        ].join("\n"),
        "index.scip.json": JSON.stringify({
          documents: [
            {
              relative_path: "a.js",
              occurrences: [
                { range: [0, 16, 21], symbol: "first", symbol_roles: 1 },
                { range: [1, 16, 22], symbol: "second", symbol_roles: 1 },
                { range: [4, 8, 11], symbol: "first" },
                { range: [3, 8, 11], symbol: "second" },
              ],
            },
          ],
        }),
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const facts = factsMap["a.js"]?.facts ?? [];

        const first = facts.find(
          (fact) => fact.role === "decl" && fact.name === "first",
        );

        const second = facts.find(
          (fact) => fact.role === "decl" && fact.name === "second",
        );

        const calls = facts.filter(
          (fact) => fact.role === "call" && fact.name === "foo",
        );

        assert.ok(first?.symbol);
        assert.ok(second?.symbol);
        assert.equal(calls.length, 2);
        assert.equal(calls[0]?.origin?.symbol, second.symbol);
        assert.equal(calls[1]?.origin?.symbol, first.symbol);
      },
    );
  });

  it("tsc: const x = foo; x() origin is foo, not the variable", () => {
    withRoot(
      "origin-tsc-alias-",
      {
        "a.js": "function foo() {}\nconst x = foo;\nx();\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const facts = factsMap["a.js"]?.facts ?? [];

        const foo = facts.find(
          (f) =>
            f.role === "decl" && f.name === "foo" && f.declKind === "function",
        );

        const call = facts.find((f) => f.role === "call" && f.name === "x");

        assert.ok(foo, "decl foo");
        assert.ok(call, "call x");
        assert.equal(call.origin?.file, "a.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: const chain z = b = a = foo; b() and z() origin is foo", () => {
    withRoot(
      "origin-tsc-chain-",
      {
        "a.js":
          "function foo() {}\nconst a = foo;\nconst b = a;\nconst z = b;\nb();\nz();\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const facts = factsMap["a.js"]?.facts ?? [];

        const foo = facts.find(
          (f) =>
            f.role === "decl" && f.name === "foo" && f.declKind === "function",
        );

        const callB = facts.find((f) => f.role === "call" && f.name === "b");

        const callZ = facts.find((f) => f.role === "call" && f.name === "z");

        assert.ok(foo, "decl foo");
        assert.ok(callB, "call b");
        assert.ok(callZ, "call z");
        assert.equal(callB.origin?.file, "a.js");
        assert.equal(callB.origin?.symbol, foo.symbol);
        assert.equal(callZ.origin?.file, "a.js");
        assert.equal(callZ.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: const a = b; const b = a; each call stays on its own variable", () => {
    withRoot(
      "origin-tsc-cycle-",
      {
        "a.js": "const a = b;\nconst b = a;\na();\nb();\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const facts = factsMap["a.js"]?.facts ?? [];

        const declA = facts.find(
          (f) =>
            f.role === "decl" && f.name === "a" && f.declKind === "variable",
        );

        const declB = facts.find(
          (f) =>
            f.role === "decl" && f.name === "b" && f.declKind === "variable",
        );

        const callA = facts.find((f) => f.role === "call" && f.name === "a");

        const callB = facts.find((f) => f.role === "call" && f.name === "b");

        assert.ok(declA, "decl a");
        assert.ok(declB, "decl b");
        assert.ok(callA, "call a");
        assert.ok(callB, "call b");
        assert.equal(callA.origin?.file, "a.js");
        assert.equal(callA.origin?.symbol, declA.symbol);
        assert.equal(callB.origin?.file, "a.js");
        assert.equal(callB.origin?.symbol, declB.symbol);
      },
    );
  });

  it("tsc: import * as ns; ns.foo() origin is foo in b.js", () => {
    withRoot(
      "origin-tsc-ns-",
      {
        "a.js": 'import * as ns from "./b.js";\nns.foo();\n',
        "b.js": "export function foo() {}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const foo = declFoo(factsMap);

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "call foo");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: ns.foo() and ns.bar() in a.js share one batched symbol query", () => {
    withRoot(
      "origin-tsc-batch-",
      {
        "a.js": 'import * as ns from "./b.js";\nns.foo();\nns.bar();\n',
        "b.js": "export function foo() {}\nexport function bar() {}\n",
      },
      (root) => {
        const orig = Checker.prototype.getSymbolAtPosition;
        const originalNode = Checker.prototype.getSymbolAtLocation;
        const batches: number[] = [];
        let singles = 0;

        Checker.prototype.getSymbolAtLocation = function (
          this: Checker,
          requested: TsNode | readonly TsNode[],
        ) {
          if (
            Array.isArray(requested) &&
            requested.some((node: TsNode) =>
              node.getSourceFile()?.fileName.includes(path.basename(root)),
            )
          ) {
            batches.push(requested.length);
          }

          const at = originalNode as unknown as (
            nodes: TsNode | readonly TsNode[],
          ) => unknown;

          return at.call(this, requested);
        } as typeof originalNode;

        Checker.prototype.getSymbolAtPosition = function (
          this: Checker,
          file: string,
          pos: number | readonly number[],
        ) {
          const abs = typeof file === "string" ? file : "";

          if (abs.includes(path.basename(root))) {
            if (typeof pos === "number") singles += 1;

            else batches.push(pos.length);
          }

          const at = orig as unknown as (
            file: string,
            pos: number | readonly number[],
          ) => unknown;

          return at.call(
            this,
            file,
            pos,
          );
        } as typeof orig;

        try {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const factsMap = buildFactsMap(fileMap);
          const foo = declFoo(factsMap);

          const bar = factsMap["b.js"]?.facts.find(
            (f) =>
              f.role === "decl" &&
              f.name === "bar" &&
              f.declKind === "function",
          );

          const calls =
            factsMap["a.js"]?.facts.filter((f) => f.role === "call") ?? [];

          const callFoo = calls.find((f) => f.name === "foo");

          const callBar = calls.find((f) => f.name === "bar");

          assert.ok(foo, "decl foo");
          assert.ok(bar, "decl bar");
          assert.ok(callFoo, "call foo");
          assert.ok(callBar, "call bar");
          assert.equal(callFoo.origin?.file, "b.js");
          assert.equal(callFoo.origin?.symbol, foo.symbol);
          assert.equal(callBar.origin?.file, "b.js");
          assert.equal(callBar.origin?.symbol, bar.symbol);
          assert.equal(batches.length, 1);
          assert.ok((batches[0] ?? 0) >= 2);
          assert.equal(singles, 0);
        }

        finally {
          Checker.prototype.getSymbolAtPosition = orig;
          Checker.prototype.getSymbolAtLocation = originalNode;
        }
      },
    );
  });

  it("tsc: default import foo() origin is the default function", () => {
    withRoot(
      "origin-tsc-default-",
      {
        "a.js": 'import foo from "./b.js";\nfoo();\n',
        "b.js": "export default function foo() {}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const foo = declFoo(factsMap);

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "call foo");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: barrel import foo() origin.file is defining b.js", () => {
    withRoot(
      "origin-tsc-barrel-",
      {
        "a.js": 'import { foo } from "./barrel.js";\nfoo();\n',
        "barrel.js": 'export { foo } from "./b.js";\n',
        "b.js": "export function foo() {}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const foo = declFoo(factsMap);

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "call foo");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("o.foo() after const o = { foo } origin is function foo", () => {
    withRoot(
      "origin-scip-obj-",
      {
        "a.js": "function foo() {}\nconst o = { foo };\no.foo();\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const facts = factsMap["a.js"]?.facts ?? [];

        const foo = facts.find(
          (f) =>
            f.role === "decl" && f.name === "foo" && f.declKind === "function",
        );

        const call = facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "o",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "call o.foo");
        assert.equal(call.origin?.file, "a.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("extractOnly SCIP: o.foo() in b.js still origins foo declared in a.js", () => {
    withRoot(
      "origin-scip-incr-",
      {
        "a.js": "export function foo() {}\n",
        "b.js":
          'import { foo as renamed } from "./a.js";\nconst o = { foo: renamed };\no.foo();\n',
      },
      (root) => {
        const { fileMap, factsMap } = factsOf(root);

        const foo = factsMap["a.js"]?.facts.find(
          (f) =>
            f.role === "decl" && f.name === "foo" && f.declKind === "function",
        );

        const call = factsMap["b.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "o",
        );

        assert.ok(foo?.symbol, "decl foo");
        assert.ok(call, "call o.foo");
        assert.equal(call.origin?.file, "a.js");
        assert.equal(call.origin?.symbol, foo.symbol);

        const again = buildFactsMap(fileMap, {
          extractOnly: new Set(["b.js"]),
          seedFacts: factsMap,
        });

        const callAgain = again["b.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "o",
        );

        assert.equal(callAgain?.origin?.file, "a.js");
        assert.equal(callAgain?.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: super.meth from another file origin is C.meth", () => {
    withRoot(
      "origin-tsc-super-",
      {
        "a.js":
          'import { C } from "./b.js";\nclass D extends C { other() { super.meth(); } }\n',
        "b.js": "export class C { meth() {} }\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);

        const meth = factsMap["b.js"]?.facts.find(
          (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
        );

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "meth" && f.object === "super",
        );

        assert.ok(meth, "decl C.meth");
        assert.ok(call, "super.meth");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, meth.symbol);
      },
    );
  });

  it("tsc: super.meth in override origin is C.meth, not D.meth", () => {
    withRoot(
      "origin-tsc-super-override-",
      {
        "a.js":
          'import { C } from "./b.js";\nclass D extends C { meth() { super.meth(); } }\n',
        "b.js": "export class C { meth() {} }\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);

        const base = factsMap["b.js"]?.facts.find(
          (f) => f.role === "decl" && f.name === "meth" && f.inClass === "C",
        );

        const own = factsMap["a.js"]?.facts.find(
          (f) => f.role === "decl" && f.name === "meth" && f.inClass === "D",
        );

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "meth" && f.object === "super",
        );

        assert.ok(base, "decl C.meth");
        assert.ok(own, "decl D.meth");
        assert.ok(call, "super.meth");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, base.symbol);
        assert.notEqual(call.origin?.symbol, own.symbol);
        assert.equal(own.overrides, base.symbol);
      },
    );
  });

  it("tsc: import(); m.foo() origin is foo in b.js", () => {
    withRoot(
      "origin-tsc-dyn-",
      {
        "a.js": 'const m = await import("./b.js");\nm.foo();\n',
        "b.js": "export function foo() {}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const foo = declFoo(factsMap);

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "m",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "m.foo");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });

  it("tsc: m.foo() when m is any has likely any and no origin", () => {
    withRoot(
      "origin-tsc-any-",
      {
        "a.ts": "function bar(m: any) { m.foo(); }\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);

        const call = factsMap["a.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "m",
        );

        assert.ok(call, "call m.foo");
        assert.equal(call.likely, "any");
        assert.equal(call.origin, undefined);
      },
    );
  });

  it("tsc: run(m: any) m.foo() has likely any and no origin", () => {
    withRoot(
      "origin-tsc-any-run-",
      {
        "a.ts": "function run(m: any) {\n  m.foo();\n}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);

        const call = factsMap["a.ts"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "m",
        );

        assert.ok(call, "call m.foo");
        assert.equal(call.likely, "any");
        assert.equal(call.origin, undefined);
      },
    );
  });

  it("tsc: require() m.foo() origin is foo in b.js", () => {
    withRoot(
      "origin-tsc-req-",
      {
        "a.js": 'const m = require("./b.js");\nm.foo();\n',
        "b.js": "export function foo() {}\n",
      },
      (root) => {
        const { factsMap } = factsOf(root);
        const foo = declFoo(factsMap);

        const call = factsMap["a.js"]?.facts.find(
          (f) => f.role === "call" && f.name === "foo" && f.object === "m",
        );

        assert.ok(foo, "decl foo");
        assert.ok(call, "m.foo");
        assert.equal(call.origin?.file, "b.js");
        assert.equal(call.origin?.symbol, foo.symbol);
      },
    );
  });
});
