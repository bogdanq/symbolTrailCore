import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../model/types.ts";
import {
  declaration,
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { call, possible } from "./returned-fixture.ts";

function checkPropertyKeys(source: Fact[], facts: Fact[], file: string) {
  const f1 = functionDeclaration(source, "f1");

  assert.deepEqual(
    source.find((fact) => fact.name === "f1" && fact.access === "read")?.origin,
    { file, symbol: f1.symbol },
  );

  const keys = facts.filter((fact) => fact.referenceKind === "property-key");

  assert.deepEqual(
    keys.map((fact) => fact.name),
    ["f1", "f1", "f1", "f2"],
  );

  const property = source.find(
    (fact) => fact.declKind === "variable" && fact.name === "f1",
  );

  assert.ok(property, "f1");

  for (const key of keys.slice(0, 2)) {
    assert.deepEqual(key.origin, { file, symbol: property.symbol });
  }
}

function checkBindings(
  facts: Fact[],
  entry: string,
  source: Fact[],
  file: string,
) {
  const target = (name: string) => functionDeclaration(source, name).symbol;

  for (const name of ["f1", "run", "act", "maybe"]) {
    const local = declaration(facts, name);
    assert.equal(local.declKind, "variable");
    const binding = { file: entry, symbol: local.symbol };

    const usage = call(
      facts,
      undefined,
      name,
    );

    assert.deepEqual(usage.binding, binding);

    if (name === "f1" || name === "run") {
      assert.deepEqual(usage.origin, { file, symbol: target("f1") });
      assert.equal(usage.originResolution?.target, "declaration");
      assert.equal(usage.targetCandidates, undefined);
      continue;
    }

    const targets =
      name === "act"
        ? [target("save"), target("remove")].sort()
        : [target("remove")];

    assert.deepEqual(
      possible(
        usage,
        true,
        binding,
      ),
      targets,
    );
  }
}

for (const extension of ["js", "ts"]) {
  const param = extension === "ts" ? "flag: number" : "flag";

  it(`keeps destructured bindings and follows their factory fields (${extension})`, () => {
    const file = `factory.${extension}`;
    const entry = `entry.${extension}`;

    withFacts(
      {
        [file]: `export const foo = () => {
  const f1 = () => {};
  return { f1 };
};
const save = () => {};
const remove = () => {};
export function choose(${param}) {
  return flag ? { f1: save } : { f1: remove };
}
export function optional(${param}) {
  return flag ? { f1: save } : { f2: remove };
}`,
        [entry]: `import { foo, choose as make, optional } from "./${file}";
const { f1 } = foo();
const output = foo();
const { f1: run } = output;
const { f1: act } = make(1);
const { f2: maybe } = optional(1);
f1(); run(); act(); maybe?.();`,
      },
      (map) => {
        const source = factsOf(map, file);
        const facts = factsOf(map, entry);

        checkPropertyKeys(
          source,
          facts,
          file,
        );

        checkBindings(
          facts,
          entry,
          source,
          file,
        );
      },
    );
  });
}

it("keeps the same binding and unique origin across repeated calls after a switch", () => {
  const file = "repeat.ts";

  const code = `function save() {}
function createApi(mode: number) {
  switch (mode) {
    case 1: return { submit: save };
    default: return { submit: save };
  }
}
const { submit: run } = createApi(1);
run();
run();`;

  withFacts({ [file]: code }, (map) => {
    const facts = factsOf(map, file);
    const save = functionDeclaration(facts, "save");
    const run = declaration(facts, "run");

    const calls = facts.filter(
      (fact) => fact.role === "call" && fact.name === "run",
    );

    assert.equal(calls.length, 2);

    for (const usage of calls) {
      assert.deepEqual(usage.binding, { file, symbol: run.symbol });
      assert.deepEqual(usage.origin, { file, symbol: save.symbol });
      assert.equal(usage.targetCandidates, undefined);
    }
  });
});
