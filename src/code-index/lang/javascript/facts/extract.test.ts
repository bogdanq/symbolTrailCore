/** Сквозной вход слоя: extractFacts(сниппет) → facts. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractFacts } from "./extract.ts";
import type { Fact } from "../../../fact-graph/model/types.ts";

const SNIPPET = `export function visit() {}
export class JSReactExtractor {
  extract() {}
}
function inner() {
  visit();
  new JSReactExtractor().extract();
  foo1().foo2(a);
}
`;

function factsOf(code: string, file = "snippet.ts"): Fact[] {
  return extractFacts(code, file).facts;
}

describe("extractFacts", () => {
  for (const extension of ["js", "ts"]) {
    it(`records exact call ranges after Unicode, for nested and optional calls (${extension})`, () => {
      const code =
        'foo(); const text = "😀";\nobj.foo(a, inner()); obj?.foo?.(b);\nnew Foo();';

      const facts = factsOf(code, `a.${extension}`);

      const calls = facts.filter((fact) => fact.role === "call");

      const expressions = [
        "foo()",
        "obj.foo(a, inner())",
        "inner()",
        "obj?.foo?.(b)",
        "new Foo()",
      ];

      assert.equal(calls.length, expressions.length);

      for (const [index, fact] of calls.entries()) {
        const expression = expressions[index]!;
        const start = code.indexOf(expression);
        const name = code.indexOf(fact.name, start);

        assert.equal(fact.call_start, start);
        assert.equal(fact.call_end, start + expression.length);
        assert.equal(fact.name_start, name);
        assert.equal(fact.name_end, name + fact.name.length);

        assert.equal(
          fact.span_start,
          undefined,
          "decl spans retain their meaning",
        );
      }
    });
  }

  it("records JSX call ranges on the opening tag, excluding intrinsic tags", () => {
    const code = "<div><Foo value={foo()} /><ns.Foo></ns.Foo></div>";
    const facts = factsOf(code, "a.tsx");

    const calls = facts.filter((fact) => fact.role === "call");

    assert.deepEqual(
      calls.map((fact) => code.slice(fact.call_start, fact.call_end)),
      ["<Foo value={foo()} />", "foo()", "<ns.Foo>"],
    );

    assert.deepEqual(
      calls.map((fact) => code.slice(fact.name_start, fact.name_end)),
      ["Foo", "foo", "Foo"],
    );

    assert.ok(facts.some((fact) => fact.name === "div" && fact.role === "ref"));

    const key = facts.find((fact) => fact.referenceKind === "property-key");

    assert.equal(key?.name, "value");
    assert.equal(code.slice(key?.name_start, key?.name_end), "value");
  });

  describe("decls and calls", () => {
    it("decls, chained calls, no ref on callee ident", () => {
      const facts = factsOf(SNIPPET);

      assert.ok(
        facts.some(
          (f) =>
            f.role === "decl" &&
            f.name === "visit" &&
            f.declKind === "function",
        ),
        "decl function visit",
      );

      assert.ok(
        facts.some(
          (f) =>
            f.role === "decl" &&
            f.name === "inner" &&
            f.declKind === "function",
        ),
        "decl function inner",
      );

      assert.ok(
        facts.some(
          (f) =>
            f.role === "decl" &&
            f.name === "extract" &&
            f.declKind === "method",
        ),
        "decl method extract",
      );

      assert.ok(
        facts.some(
          (f) =>
            f.role === "decl" &&
            f.name === "JSReactExtractor" &&
            f.declKind === "class",
        ),
        "decl class JSReactExtractor",
      );

      const visitCall = facts.find(
        (f) => f.role === "call" && f.name === "visit",
      );

      assert.equal(visitCall?.inFunction, "inner");

      const extractCall = facts.find(
        (f) =>
          f.role === "call" && f.name === "extract" && f.inFunction === "inner",
      );

      assert.ok(extractCall, "call extract in inner");

      assert.ok(
        (extractCall.object != null &&
          extractCall.object.includes("JSReactExtractor")) ||
          extractCall.isNew === true,
        "extract object is new JSReactExtractor",
      );

      assert.ok(
        facts.some((f) => f.role === "call" && f.name === "foo1"),
        "call foo1",
      );

      const foo2 = facts.find((f) => f.role === "call" && f.name === "foo2");

      assert.ok(
        foo2?.object != null && foo2.object.includes("foo1"),
        "foo2 object from foo1",
      );

      assert.deepEqual(foo2?.args, ["a"]);

      const chain = factsOf("obj.foo().foo2();\n");

      const foo = chain.find((f) => f.role === "call" && f.name === "foo");

      const chained = chain.find((f) => f.role === "call" && f.name === "foo2");

      assert.equal(foo?.object, "obj");
      assert.equal(chained?.object, "obj.foo");

      const visitCallLine =
        SNIPPET.split("\n").findIndex((row) => row.trim() === "visit();") + 1;

      assert.equal(
        facts.some(
          (f) =>
            f.role === "ref" && f.name === "visit" && f.line === visitCallLine,
        ),
        false,
        "visit() is call, not ref",
      );
    });
  });

  describe("types", () => {
    it("does not emit type or ref for strings or comments", () => {
      const facts = factsOf(
        `const x: Foo = y;
const s = "visit";
// visit
`,
      );

      assert.ok(
        facts.some((f) => f.role === "type" && f.name === "Foo"),
        "type annotation Foo is role type",
      );

      assert.equal(
        facts.some((f) => f.role === "call" && f.name === "Foo"),
        false,
      );

      assert.equal(
        facts.some((f) => f.name === "visit"),
        false,
      );

      assert.ok(facts.some((f) => f.role === "ref" && f.name === "y"));
    });

    it("named types are decls; every type position is role type, not call", () => {
      const facts = factsOf(`export type Foo<T> = T;
export interface Bar extends Baz { x: Foo<T>; }
export enum E { A }
type U = Foo | Bar;
type A = Foo[];
type N = ns.Foo;
type Q = typeof Foo;
type I = Foo & Bar;
function f(x: Foo): Bar { return x as Foo; }
const s = 0 satisfies Foo;
const z: Foo<T> = s;
`);

      assert.ok(
        facts.some(
          (f) => f.role === "decl" && f.name === "Foo" && f.declKind === "type",
        ),
      );

      assert.ok(
        facts.some(
          (f) => f.role === "decl" && f.name === "Bar" && f.declKind === "type",
        ),
      );

      assert.ok(
        facts.some(
          (f) => f.role === "decl" && f.name === "E" && f.declKind === "type",
        ),
      );

      const typeFoo = facts.filter(
        (f) => f.role === "type" && f.name === "Foo",
      );

      assert.ok(
        typeFoo.length >= 6,
        "annotation, generic, union, array, nested, typeof, as, satisfies",
      );

      assert.equal(
        facts.some(
          (f) =>
            f.role === "call" &&
            (f.name === "Foo" || f.name === "Bar" || f.name === "Baz"),
        ),
        false,
      );

      assert.ok(facts.some((f) => f.role === "type" && f.name === "Baz"));
      assert.ok(facts.some((f) => f.role === "type" && f.name === "Bar"));

      assert.ok(
        facts.some(
          (f) => f.role === "type" && f.name === "Foo" && f.object === "ns",
        ),
      );

      assert.equal(
        facts.some((f) => f.role === "ref" && f.name === "number"),
        false,
      );
    });

    it("type Foo = { x } and interface Bar { y } emit field decls with parent the type", () => {
      const facts = factsOf(`export type Foo = { x: string };
export interface Bar { y: Foo }
type A = { x: number };
`);

      const foo = facts.find(
        (f) => f.role === "decl" && f.name === "Foo" && f.declKind === "type",
      );

      const bar = facts.find(
        (f) => f.role === "decl" && f.name === "Bar" && f.declKind === "type",
      );

      const a = facts.find(
        (f) => f.role === "decl" && f.name === "A" && f.declKind === "type",
      );

      const xFoo = facts.find(
        (f) => f.role === "decl" && f.name === "x" && f.parent === foo?.symbol,
      );

      const xA = facts.find(
        (f) => f.role === "decl" && f.name === "x" && f.parent === a?.symbol,
      );

      const y = facts.find(
        (f) => f.role === "decl" && f.name === "y" && f.declKind === "variable",
      );

      assert.ok(foo?.symbol);
      assert.ok(xFoo, "decl x parent Foo");
      assert.equal(xFoo?.declKind, "variable");
      assert.notEqual(xFoo?.symbol, xA?.symbol);
      assert.equal(y?.parent, bar?.symbol);
      assert.ok(facts.some((f) => f.role === "type" && f.name === "Foo"));
    });
  });

  describe("jsx, args, imports", () => {
    it("jsx component call zips identifier props like function args; literals and spread stay out", () => {
      const jsx = factsOf(
        'function App() { return <Foo bar={a} baz={(b)} n={1} {...xs} title="s" flag qux={obj.c} />; }\n',
        "snippet.tsx",
      );

      const foo = jsx.find((f) => f.role === "call" && f.name === "Foo");

      assert.ok(foo);
      assert.deepEqual(foo?.args, ["a", "b"]);

      assert.equal(
        jsx.some(
          (f) =>
            f.name === "bar" &&
            (f.role === "call" ||
              (f.role === "ref" && f.referenceKind == null)),
        ),
        false,
      );

      assert.equal(
        jsx.find((f) => f.role === "ref" && f.name === "a")?.jsxAttr,
        "bar",
      );

      assert.ok(jsx.some((f) => f.role === "ref" && f.name === "xs"));

      assert.equal(
        jsx.find((f) => f.role === "ref" && f.name === "obj")?.jsxAttr,
        "qux",
      );

      assert.equal(
        jsx
          .filter(
            (f) => f.name === "flag" || f.name === "n" || f.name === "title",
          )
          .every((f) => f.role === "ref" && f.referenceKind === "property-key"),
        true,
      );

      const member = factsOf(
        "function App() { return <Foo.Bar baz={b} />; }\n",
        "snippet.tsx",
      );

      const bar = member.find((f) => f.role === "call" && f.name === "Bar");

      assert.equal(bar?.object, "Foo");
      assert.deepEqual(bar?.args, ["b"]);

      const intrinsic = factsOf(
        "function App() { return <div title={a} />; }\n",
        "snippet.tsx",
      );

      const div = intrinsic.find((f) => f.name === "div");

      assert.equal(div?.role, "ref");
      assert.equal(div?.args, undefined);

      const callback = factsOf(
        "function App() { return <Foo bar={() => a()} />; }\n",
        "snippet.tsx",
      );

      const inner = callback.find((f) => f.role === "call" && f.name === "a");

      assert.equal(
        callback.find((f) => f.role === "call" && f.name === "Foo")?.args,
        undefined,
      );

      assert.equal(inner?.jsxAttr, "bar");

      assert.equal(
        callback.find((f) => f.role === "decl" && f.name === "anonymous")
          ?.jsxAttr,
        undefined,
      );

      const call = factsOf('foo(a, 1, ...xs, "s");\n').find(
        (f) => f.role === "call" && f.name === "foo",
      );

      assert.deepEqual(call?.args, ["a"]);

      assert.ok(
        factsOf('foo(a, 1, ...xs, "s");\n').some(
          (f) => f.role === "ref" && f.name === "xs",
        ),
      );
    });

    it("import locals are declarations without duplicate import refs", () => {
      const named = factsOf('import { foo } from "./a";\nfoo();\n');

      assert.equal(
        named.some((f) => f.role === "decl" && f.name === "foo"),
        true,
      );

      assert.ok(named.some((f) => f.role === "call" && f.name === "foo"));

      const aliased = factsOf('import { foo as bar } from "./a";\nbar();\n');

      assert.equal(
        aliased.some((f) => f.role === "decl" && f.name === "bar"),
        true,
      );

      assert.ok(aliased.some((f) => f.role === "call" && f.name === "bar"));

      const def = factsOf('import foo from "./a";\nfoo();\n');

      assert.equal(
        def.some((f) => f.role === "decl" && f.name === "foo"),
        true,
      );

      const ns = factsOf('import * as ns from "./a";\nns.foo();\n');

      assert.equal(
        ns.some((f) => f.role === "decl" && f.name === "ns"),
        true,
      );

      for (const facts of [named, aliased, def, ns]) {
        assert.equal(
          facts.some((fact) => fact.role === "ref" && fact.line === 1),
          false,
        );
      }
    });
  });

  describe("parent, span, access, heritage", () => {
    it("call parent is enclosing decl.symbol, not inFunction", () => {
      const facts = factsOf("function foo() { bar(); }\n");

      const foo = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      const bar = facts.find((f) => f.role === "call" && f.name === "bar");

      assert.ok(foo?.symbol);
      assert.equal(bar?.parent, foo.symbol);
      assert.equal(bar?.inFunction, "foo");
      assert.notEqual(bar?.parent, foo.name);
    });

    it("nested function: parent is the inner decl symbol", () => {
      const facts = factsOf("function foo() { function bar() { baz(); } }\n");

      const foo = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      const bar = facts.find(
        (f) =>
          f.role === "decl" && f.name === "bar" && f.declKind === "function",
      );

      const baz = facts.find((f) => f.role === "call" && f.name === "baz");

      assert.ok(foo?.symbol);
      assert.ok(bar?.symbol);
      assert.equal(bar?.parent, foo.symbol);
      assert.equal(baz?.parent, bar.symbol);
      assert.equal(baz?.inFunction, "bar");
    });

    it("decl has signature and source span", () => {
      const code = "function foo(a, b) { return a; }\n";
      const facts = factsOf(code);

      const foo = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      assert.ok(foo);
      assert.ok(foo.signature?.includes("foo(a, b)"));

      if (foo.span_start == null || foo.span_end == null) assert.fail("span");

      assert.ok(foo.span_end > foo.span_start);

      assert.equal(
        code.slice(foo.span_start, foo.span_end).startsWith("function foo"),
        true,
      );
    });

    it("decl span starts at JSDoc when /** precedes function foo", () => {
      const code = "/** docs */\nfunction foo() {}\n";
      const facts = factsOf(code, "a.js");

      const foo = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "function",
      );

      assert.ok(foo);
      assert.equal(foo.span_start, code.indexOf("/**"));
      const slice = code.slice(foo.span_start, foo.span_end);
      assert.equal(slice.startsWith("/**"), true);
      assert.ok(slice.includes("function foo"));
      assert.ok(foo.signature?.includes("foo()"));
      assert.equal(foo.signature?.includes("docs"), false);
    });

    it("parameter default span includes the initializer, like const fx = f(foo)", () => {
      const code = "function apply(x = foo) {}\n";
      const facts = factsOf(code, "a.js");

      const x = facts.find(
        (f) =>
          f.role === "decl" && f.name === "x" && f.declKind === "parameter",
      );

      assert.ok(x);
      assert.equal(code.slice(x.span_start, x.span_end), "x = foo");
    });

    it("const foo = 1 span is variable_declarator, name and initializer", () => {
      const code = "const foo = 1;\n";
      const facts = factsOf(code, "a.js");

      const foo = facts.find(
        (f) =>
          f.role === "decl" && f.name === "foo" && f.declKind === "variable",
      );

      assert.ok(foo);
      assert.equal(foo.line, 1);
      assert.equal(foo.span_start, code.indexOf("foo"));
      const slice = code.slice(foo.span_start, foo.span_end);
      assert.equal(slice, "foo = 1");
      assert.ok(slice.includes("foo"));
      assert.ok(slice.includes("1"));
      assert.equal(slice.includes("const"), false);
    });

    it("ref access is write on assignment, read otherwise", () => {
      const facts = factsOf("function foo() { a = 1; a; }\n");

      const writes = facts.filter(
        (f) => f.role === "ref" && f.name === "a" && f.access === "write",
      );

      const reads = facts.filter(
        (f) => f.role === "ref" && f.name === "a" && f.access === "read",
      );

      assert.equal(writes.length, 1);
      assert.equal(reads.length, 1);
    });

    it("extends/implements refs, method overrides, super.meth call", () => {
      const facts = factsOf(`class C extends B implements I {
  meth() { super.meth(); }
}
`);

      const cls = facts.find(
        (f) => f.role === "decl" && f.name === "C" && f.declKind === "class",
      );

      assert.ok(cls?.signature?.includes("class C"));
      assert.ok(facts.some((f) => f.role === "type" && f.name === "B"));
      assert.ok(facts.some((f) => f.role === "type" && f.name === "I"));

      const meth = facts.find(
        (f) =>
          f.role === "decl" && f.name === "meth" && f.declKind === "method",
      );

      assert.equal(meth?.overrides, "meth");

      const superCall = facts.find(
        (f) => f.role === "call" && f.name === "meth" && f.object === "super",
      );

      assert.ok(superCall);
      assert.equal(superCall?.inClass, "C");
      assert.equal(superCall?.parent, meth?.symbol);
    });
  });
});
