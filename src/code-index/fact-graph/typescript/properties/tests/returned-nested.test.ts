import assert from "node:assert/strict";
import { it } from "node:test";
import {
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { returnedFixture } from "./returned-fixture.ts";

for (const extension of ["js", "ts"]) {
  const file = `input.${extension}`;
  const flag = extension === "ts" ? "flag: boolean" : "flag";

  it(`links a call through a destructured named function (${extension})`, () => {
    const code = `function save() {}
function choose(${flag}) {
  return {
    testChoose: function testChoose() {
      return { run: save };
    },
  };
}
const { testChoose } = choose(false);
const { run } = testChoose();
run();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const save = functionDeclaration(facts, "save");

      const uses = facts.filter((fact) => fact.origin?.symbol === save.symbol);

      assert.deepEqual(
        uses.map((use) => [use.role, use.name]),
        [
          ["ref", "save"],
          ["call", "run"],
        ],
      );

      const { binding, localCall } = returnedFixture(facts, file);
      const run = localCall("run");

      assert.deepEqual(run.binding, binding("run"));
      assert.equal(run.targetCandidates, undefined);
    });
  });

  it(`selects the right field across nested aliases and repeated keys (${extension})`, () => {
    const factory = `factory.${extension}`;

    const source = `export function choose() {
  function save() {}
  function remove() {}
  const first = () => ({
    run: remove,
    second: () => ({
      third: () => ({ label: "leaf", run: save, cancel: remove }),
      active: true,
      run: remove,
    }),
  });
  return { first, run: remove, id: 1 };
}`;

    const entry = `import { choose as create } from "./${factory}";
const { first: start } = create();
const { second: next } = start();
const alias = next;
const { third: finish } = alias();
const result = finish();
const { run: execute, cancel: stop } = result;
const copy = execute;
execute();
copy();
stop();`;

    withFacts({ [factory]: source, [file]: entry }, (map) => {
      const facts = factsOf(map, file);
      const provider = factsOf(map, factory);
      const { binding } = returnedFixture(facts, file);

      for (const [name, target] of [
        ["start", "first"],
        ["next", "second"],
        ["alias", "second"],
        ["finish", "third"],
        ["execute", "save"],
        ["copy", "save"],
        ["stop", "remove"],
      ]) {
        const uses = facts.filter(
          (fact) => fact.name === name && fact.role !== "decl",
        );

        assert.ok(uses.length, name);

        for (const use of uses) {
          assert.deepEqual(use.origin, {
            file: factory,
            symbol: functionDeclaration(provider, target).symbol,
          });

          assert.deepEqual(use.binding, binding(name));
          assert.equal(use.targetCandidates, undefined);
        }
      }
    });
  });

  it(`keeps alternatives at the last and intermediate levels (${extension})`, () => {
    const code = `function save() {}
function remove() {}
function choose(${flag}) {
  const actions = () => flag ? { run: save } : { run: remove, id: 1 };
  if (flag) return { actions, make: () => ({ run: save, fixed: save }) };
  return { make: () => ({ fixed: save, run: remove }), actions };
}
const { actions: load, make: build } = choose(false);
const { run: direct } = load();
const { run: forwarded, fixed: stable } = build();
direct();
const copy = forwarded;
forwarded();
copy();
stable();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const { targets, candidates, localCall } = returnedFixture(facts, file);
      const pair = targets("save", "remove");

      const uses = facts.filter(
        (fact) =>
          fact.role !== "decl" &&
          ["direct", "forwarded", "copy"].includes(fact.name),
      );

      assert.deepEqual(
        uses.map((fact) => fact.role),
        ["call", "ref", "call", "call"],
      );

      for (const use of uses) assert.deepEqual(candidates(use), pair);

      const stable = localCall("stable");

      assert.deepEqual(stable.origin, {
        file,
        symbol: functionDeclaration(facts, "save").symbol,
      });

      assert.equal(stable.targetCandidates, undefined);
    });
  });

  it(`keeps three candidates and distinguishes missing and opaque paths (${extension})`, () => {
    const code = `function save() {}
function remove() {}
function archive() {}
function choose(${flag}) {
  if (flag) return {
    next() { return { run: save, partial: save, optional: save }; }
  };
  return {
    next: () => ({
      run: remove,
      get partial() { return archive; }
    })
  };
}
function select(${flag}) {
  if (flag) return {
    make: (${flag}) => flag
      ? { finish: () => ({ run: save }) }
      : { finish: () => ({ run: remove }) }
  };
  return { make: () => ({ finish: () => ({ run: archive }) }) };
}
const { next } = choose(true);
const { partial, optional } = next();
const { make } = select(false);
const { finish } = make(true);
const { run: act } = finish();
act(); partial(); optional?.();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const { targets, candidates } = returnedFixture(facts, file);

      const all = targets(
        "save",
        "remove",
        "archive",
      );

      assert.deepEqual(candidates("act"), all);
      assert.deepEqual(candidates("partial", false), targets("save"));
      assert.deepEqual(candidates("optional"), targets("save"));
    });
  });

  it(`stops at a reassigned, defaulted, typed or cyclic factory (${extension})`, () => {
    const annotation = extension === "ts" ? ": typeof make" : "";
    const doc = extension === "js" ? "/** @type {typeof make} */" : "";

    const code = `function save() {}
function other() {}
function choose() { return { make: () => ({ run: save }) }; }
const { make } = choose();
let { make: written } = choose();
written = () => ({ run: other });
const { make: fallback = written } = choose();
${doc}
const typed${annotation} = make;
const { run: a } = written();
const { run: b } = fallback();
const { run: c } = typed();
const { cycle } = cycle();
const { run: d } = cycle();
a(); b(); c(); d();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const { localCall, binding } = returnedFixture(facts, file);

      for (const name of ["a", "b", "c", "d"]) {
        const usage = localCall(name);

        assert.deepEqual(usage.binding, binding(name));
        assert.deepEqual(usage.origin, usage.binding);
        assert.equal(usage.originResolution?.target, "binding");
        assert.equal(usage.targetCandidates, undefined);
      }
    });
  });
}
