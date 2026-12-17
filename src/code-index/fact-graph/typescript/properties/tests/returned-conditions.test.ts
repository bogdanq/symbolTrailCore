import assert from "node:assert/strict";
import { it } from "node:test";
import {
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { call, possible, returnedFixture } from "./returned-fixture.ts";

for (const extension of ["js", "ts"]) {
  const file = `input.${extension}`;
  const flag = extension === "ts" ? "flag?: boolean" : "flag";

  it(`follows both objects in a conditional field after nested calls (${extension})`, () => {
    const code = `function choose() {
  function save() {}
  function remove() {}
  function other() {}
  return {
    run: other,
    first: () => ({
      second: () => ({
        run: other,
        third: (${flag}) => ({
          label: 'third',
          run: flag ? { run: save } : { run: remove },
        }),
      }),
    }),
  };
}
const { first } = choose();
const { second } = first();
const { third } = second();
const { run: r2 } = third();
r2.run();
const result = third();
result.run.run();
const nested = result["run"];
nested.run();
const { run: execute } = r2;
execute();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const { targets, candidates } = returnedFixture(facts, file);
      const pair = targets("save", "remove");

      for (const object of ["r2", "result.run", "nested"]) {
        const member = call(
          facts,
          object,
          "run",
        );

        assert.deepEqual(possible(member), pair);
      }

      assert.deepEqual(candidates("execute"), pair);
    });
  });

  it(`uses the same alternatives for returns, fields and renamed bindings (${extension})`, () => {
    const code = `function save() {}
function remove() {}
const handlers = { save, remove };
function choose(${flag}) { return flag ? { run: save } : { run: remove }; }
function make(${flag}) {
  return { run: (flag ? remove : save), same: flag ? save : save };
}
function named(${flag}) {
  return { run: flag ? handlers.save : handlers.remove };
}
const direct = choose();
const result = make();
const member = named();
const local = { run: Math.random() ? save : remove };
const { run: act } = result;
const { run: invoke } = local;
direct.run(); result.run(); make()["run"](); member.run(); local.run();
void act; act(); invoke(); result.same();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const { candidates, targets } = returnedFixture(facts, file);
      const pair = targets("save", "remove");

      const calls = facts.filter((f) => f.role === "call" && f.name === "run");

      assert.equal(calls.length, 5);

      for (const use of calls) assert.deepEqual(possible(use), pair);

      const uses = facts.filter(
        (f) => ["act", "invoke"].includes(f.name) && f.role !== "decl",
      );

      assert.deepEqual(
        uses.map((use) => use.role),
        ["ref", "call", "call"],
      );

      for (const use of uses) assert.deepEqual(candidates(use), pair);

      const same = call(
        facts,
        "result",
        "same",
      );

      assert.deepEqual(same.origin, {
        file,
        symbol: functionDeclaration(facts, "save").symbol,
      });

      assert.equal(same.targetCandidates, undefined);
    });
  });

  it(`isolates same-named fields across aliases, defaults and writes (${extension})`, () => {
    const code = `function save() {}
function remove() {}
function archive() {}
function make(${flag}) {
  return {
    primary: flag ? { run: save } : { run: remove },
    secondary: flag ? { run: archive, active: true } : { run: archive },
  };
}
const result = make();
const { run: mixed } = result["primary"];
const { run: fixed } = result.secondary;
const { run: fallback = save } = result.primary;
let { run: written } = result.primary;
written = archive;
fixed();
mixed();
fallback();
written();
fixed();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const { binding, localCall, candidates, targets } = returnedFixture(
        facts,
        file,
      );

      const fixed = facts.filter(
        (f) => f.role === "call" && f.name === "fixed",
      );

      const archive = functionDeclaration(facts, "archive");

      assert.deepEqual(candidates("mixed"), targets("save", "remove"));
      assert.equal(fixed.length, 2);

      for (const use of fixed) {
        assert.deepEqual(use.origin, { file, symbol: archive.symbol });
        assert.deepEqual(use.binding, binding("fixed"));
        assert.equal(use.targetCandidates, undefined);
      }

      for (const name of ["fallback", "written"]) {
        const use = localCall(name);

        assert.deepEqual(use.origin, binding(name));
        assert.deepEqual(use.binding, use.origin);
        assert.equal(use.targetCandidates, undefined);
      }
    });
  });

  it(`does not restore the alternatives of a replaced property (${extension})`, () => {
    const code = `function save() {}
function remove() {}
function other() {}
function make(${flag}) { return { run: flag ? save : remove }; }
const output = make();
output.run = other;
const { run: replaced } = output;
replaced();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const { binding, localCall } = returnedFixture(facts, file);
      const use = localCall("replaced");

      assert.deepEqual(use.origin, binding("replaced"));
      assert.equal(use.targetCandidates, undefined);
    });
  });

  it(`keeps nested alternatives separate from other fields and missing paths (${extension})`, () => {
    const code = `function save() {}
function remove() {}
function archive() {}
function other() {}
function getUnknown() { return other; }
function make(${flag}) {
  return {
    action: flag ? { run: save } : {},
    choices: flag ? save : (Math.random() ? remove : archive),
    incomplete: flag ? save : getUnknown(),
    unrelated: flag ? other : archive,
  };
}
const { action: result, choices: execute, incomplete: partial } = make();
result.run?.(); execute(); partial();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const { targets, candidates } = returnedFixture(facts, file);

      const optional = call(
        facts,
        "result",
        "run",
      );

      const all = targets(
        "save",
        "remove",
        "archive",
      );

      assert.deepEqual(possible(optional), targets("save"));
      assert.deepEqual(candidates("execute"), all);
      assert.deepEqual(candidates("partial", false), targets("save"));
    });
  });
}
