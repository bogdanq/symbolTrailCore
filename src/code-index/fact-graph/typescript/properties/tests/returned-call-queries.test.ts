import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import type { Node as TsNode } from "../../../../ts-runtime/ast.ts";
import { Checker } from "../../../../ts-runtime/sync.ts";
import {
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { returnedFixture } from "./returned-fixture.ts";

function recordBatchPositions(test: TestContext) {
  const lookup = test.mock.method(Checker.prototype, "getSymbolAtLocation");

  return () =>
    lookup.mock.calls.flatMap(({ arguments: [nodes] }) =>
      Array.isArray(nodes) ? nodes.map((node: TsNode) => node.getStart()) : [],
    );
}

for (const extension of ["js", "ts"]) {
  it(`shares a binding query across direct calls and JSX reads (${extension}x)`, (test) => {
    const file = `input.${extension}x`;
    const positions = recordBatchPositions(test);

    const code = `function save() {}
function remove() {}
function foo(flag = true) { return { a: save, action: flag ? save : remove }; }
function Comp() { return null; }
const { a, action: run } = foo();
const b = () => {};
a(); a();
run(); run();
b(); b();
const view = <Comp prop={a} other={b} />;`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const { binding, targets, candidates } = returnedFixture(facts, file);

      assert.deepEqual(positions(), [
        code.indexOf("a, action:"),
        code.indexOf("run }"),
      ]);

      const calls = facts.filter((f) => f.role === "call" && f.name === "run");

      assert.equal(calls.length, 2);

      for (const call of calls) {
        assert.deepEqual(candidates(call), targets("save", "remove"));
      }

      for (const name of ["a", "b"]) {
        const uses = facts.filter(
          (f) => f.name === name && (f.role === "call" || f.access === "read"),
        );

        const target = functionDeclaration(facts, name === "a" ? "save" : "b");

        assert.deepEqual(
          uses.map((f) => f.role),
          ["call", "call", "ref"],
        );

        for (const use of uses) {
          assert.deepEqual(use.origin, { file, symbol: target.symbol });

          assert.deepEqual(
            use.binding,
            name === "a" ? binding("a") : undefined,
          );

          assert.equal(use.targetCandidates, undefined);
        }
      }
    });
  });

  it(`keeps shadowed bindings, members and constructors separate (${extension})`, (test) => {
    const file = `input.${extension}`;
    const positions = recordBatchPositions(test);

    const code = `function save() {}
function remove() {}
function make() { return { run: save }; }
const { run } = make();
const obj = { run: remove };
run();
obj.run();
obj["run"]();
new run();
function shadow() {
  const { run } = other();
  run(); run();
}
function other() { return { run: remove }; }
run();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const save = functionDeclaration(facts, "save").symbol;
      const remove = functionDeclaration(facts, "remove").symbol;
      const { binding } = returnedFixture(facts, file);

      const calls = facts.filter((f) => f.role === "call" && f.name === "run");

      assert.deepEqual(positions(), [
        code.indexOf("run } = make"),
        code.indexOf("obj.run") + "obj.".length,
        code.indexOf('"run"'),
        code.indexOf("new run") + "new ".length,
        code.indexOf("run } = other"),
      ]);

      assert.deepEqual(
        calls.map((call) => call.origin?.symbol),
        [save, remove, remove, binding("run").symbol, remove, remove, save],
      );
    });
  });
}
