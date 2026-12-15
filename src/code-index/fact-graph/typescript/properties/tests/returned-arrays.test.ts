import assert from "node:assert/strict";
import { it } from "node:test";
import {
  declaration,
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { call, possible } from "./returned-fixture.ts";

for (const extension of ["js", "ts"]) {
  const file = `input.${extension}`;
  const flag = extension === "ts" ? "flag: boolean" : "flag";

  it(`resolves positions in returned arrays and keeps local bindings (${extension})`, () => {
    const source = `function make() {
  const save = () => {};
  const remove = () => {};
  return [save, remove];
}
const [save] = make();
const output = make();
const [, run] = output;
save();
run();
output[0]();
make()[1]();`;

    withFacts({ [file]: source }, (map) => {
      const facts = factsOf(map, file);
      const invoke = call.bind(undefined, facts);

      for (const [name, object, key, target] of [
        ["save", "output", "0", "save"],
        ["run", "make", "1", "remove"],
      ] as const) {
        const usage = invoke(undefined, name);

        const symbol = functionDeclaration(facts, target).symbol;

        const local = facts.find(
          (fact) => fact.name === name && fact.declKind === "variable",
        );

        assert.ok(local, name);
        assert.deepEqual(usage.binding, { file, symbol: local.symbol });

        for (const site of [usage, invoke(object, key)]) {
          assert.deepEqual(site.origin, { file, symbol });
          assert.equal(site.targetCandidates, undefined);
        }
      }
    });
  });

  it(`uses only the selected position across branches (${extension})`, () => {
    const source = `function save() {}
function remove() {}
function choose(${flag}) { return flag ? [save, remove] : [remove, remove]; }
const [run, same] = choose(true);
const pair = choose(false);
run(); same(); pair[0](); pair[1]();
function missing(${flag}) { return flag ? [save] : []; }
const [optional] = missing(true);
optional?.();
function unknown(${flag}) { return flag ? [save] : [...choose(false)]; }
const array = unknown(true);
array[0]();`;

    withFacts({ [file]: source }, (map) => {
      const facts = factsOf(map, file);
      const invoke = call.bind(undefined, facts);
      const save = functionDeclaration(facts, "save").symbol;
      const remove = functionDeclaration(facts, "remove").symbol;
      const both = [save, remove].sort();

      const bound = (name: string) =>
        possible(
          invoke(undefined, name),
          true,
          { file, symbol: declaration(facts, name).symbol },
        );

      assert.deepEqual(bound("run"), both);
      assert.deepEqual(possible(invoke("pair", "0")), both);

      assert.deepEqual(invoke(undefined, "same").origin, {
        file,
        symbol: remove,
      });

      assert.deepEqual(invoke("pair", "1").origin, { file, symbol: remove });
      assert.deepEqual(bound("optional"), [save]);
      assert.deepEqual(possible(invoke("array", "0"), false), [save]);
    });
  });

  it(`does not guess overwritten, dynamic or shifted positions (${extension})`, () => {
    const source = `function save() {}
function other() {}
function make() { return [save]; }
const arr = make();
arr[0] = other;
const [changed] = arr;
changed(); arr[0]();
const key = 0;
const stable = make();
stable[key]();
const indirect = make();
const alias = indirect;
alias[key] = other;
indirect[0]();
const reordered = make();
reordered.reverse();
reordered[0]();
function shifted() { return [...stable, other]; }
const [first] = shifted();
first(); shifted()[0]();
const [withDefault = other] = make();
withDefault();`;

    withFacts({ [file]: source }, (map) => {
      const facts = factsOf(map, file);
      const invoke = call.bind(undefined, facts);

      for (const name of ["changed", "first", "withDefault"]) {
        const usage = invoke(undefined, name);

        assert.deepEqual(usage.origin, {
          file,
          symbol: declaration(facts, name).symbol,
        });

        assert.equal(usage.targetCandidates, undefined);
      }

      for (const object of ["arr", "indirect", "reordered", "shifted"]) {
        const written = invoke(object, "0");

        assert.equal(
          written.origin,
          undefined,
          object,
        );

        assert.equal(
          written.targetCandidates,
          undefined,
          object,
        );
      }

      assert.ok(
        !facts.some((fact) => fact.role === "call" && fact.object === "stable"),
      );
    });
  });
}

it("keeps a skipped tuple slot when following an imported factory", () => {
  const source = `function save() {}
export const make = () => [0, save] as const;`;

  const usage = `import { make } from "./factory";
const [, run] = make();
run();
const pair = make();
pair[1]();`;

  withFacts({ "factory.ts": source, "input.ts": usage }, (map) => {
    const facts = factsOf(map, "input.ts");
    const invoke = call.bind(undefined, facts);

    const symbol = functionDeclaration(
      factsOf(map, "factory.ts"),
      "save",
    ).symbol;

    for (const site of [invoke(undefined, "run"), invoke("pair", "1")]) {
      assert.deepEqual(site.origin, { file: "factory.ts", symbol });
    }
  });
});

it("preserves local setters for declared and explicitly typed tuple contracts", () => {
  const file = "hooks.ts";

  const code = `type Dispatch<T> = (value: T) => void;
declare function useState<T>(initial: T): [T, Dispatch<T>];
const [count, setCount] = useState(0);
setCount(1);
function useCounter(): [number, Dispatch<number>] {
  const update = (value: number) => {};
  return [0, update];
}
const [, run] = useCounter();
run(2);`;

  withFacts({ [file]: code }, (map) => {
    const facts = factsOf(map, file);
    const invoke = call.bind(undefined, facts);

    for (const name of ["setCount", "run"]) {
      const usage = invoke(undefined, name);

      assert.deepEqual(usage.binding, {
        file,
        symbol: declaration(facts, name).symbol,
      });

      assert.deepEqual(usage.origin, usage.binding);
      assert.equal(usage.targetCandidates, undefined);
    }
  });
});
