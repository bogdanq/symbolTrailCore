import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../model/types.ts";
import {
  declaration,
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { call } from "./returned-fixture.ts";

function invocation(facts: Fact[], file: string, name = "run") {
  const fact = call(
    facts,
    undefined,
    name,
  );

  assert.deepEqual(fact.binding, {
    file,
    symbol: declaration(facts, name).symbol,
  });

  return fact;
}

function assertLocal(facts: Fact[], file: string, names: string[]) {
  for (const name of names) {
    const usage = invocation(
      facts,
      file,
      name,
    );

    assert.deepEqual(usage.origin, usage.binding);
    assert.equal(usage.targetCandidates, undefined);
  }
}

function assertPartialSave(facts: Fact[], file: string) {
  const run = invocation(facts, file);

  assert.equal(run.origin, undefined);
  assert.equal(run.originResolution, undefined);
  assert.equal(run.targetCandidates?.reason, "union");
  assert.equal(run.targetCandidates.complete, false);

  assert.deepEqual(run.targetCandidates.targets, [
    {
      kind: "indexed",
      file,
      target: "declaration",
      symbol: functionDeclaration(facts, "save").symbol,
    },
  ]);
}

for (const extension of ["js", "ts"]) {
  const file = `input.${extension}`;
  const arg = extension === "ts" ? "flag: boolean" : "flag";

  it(`keeps defaults, writes, dynamic keys and shadowing local (${extension})`, () => {
    const annotation = extension === "ts" ? ": { f1: () => void }" : "";

    const doc =
      extension === "ts" ? "" : "/** @returns {{ f1: () => void }} */";

    withFacts(
      {
        [file]: `const save = () => {};
const other = () => {};
function make() { return { f1: save }; }
function mutated() { return { f1: save }; }
${doc}
function typed()${annotation} { return { f1: save }; }
const { f1: declared } = typed();
const { f1: fallback = other } = make();
const key = 'f1';
const { [key]: dynamic } = make();
let { f1: written } = make();
written = other;
const output = mutated();
output.f1 = other;
const { f1: changed } = output;
function shadow({ f1: param }${annotation}) { param(); }
declared(); fallback(); dynamic(); written(); changed();`,
      },
      (map) => {
        assertLocal(
          factsOf(map, file),
          file,
          ["declared", "fallback", "dynamic", "written", "changed", "param"],
        );
      },
    );
  });

  it(`does not resolve a destructured call to a getter or setter (${extension})`, () => {
    const source = `function save() {}
function load() { return { get f1() { return save; }, set f2(value) {} }; }
const { f1: run, f2: write } = load();
run(); write();`;

    withFacts({ [file]: source }, (map) => {
      assertLocal(
        factsOf(map, file),
        file,
        ["run", "write"],
      );
    });
  });

  it(`keeps only proven functions beside a getter (${extension})`, () => {
    const source = `function save() {}
function remove() {}
function load(${arg}) {
  if (flag) return { get f1() { return remove; } };
  return { f1: save };
}
const { f1: run } = load(true);
run();`;

    withFacts({ [file]: source }, (map) => {
      assertPartialSave(factsOf(map, file), file);
    });
  });

  it(`keeps a narrowed property through destructuring (${extension})`, () => {
    const source = `function save() {}
function remove() {}
function load(${arg}) {
  return flag ? { f1: save } : { f2: remove };
}
const res = load(true);
if (res.f1) {
  const { f1: run } = res;
  run();
  res.f1();
}`;

    withFacts({ [file]: source }, (map) => {
      const facts = factsOf(map, file);

      const run = invocation(facts, file);

      const save = functionDeclaration(facts, "save");

      assert.deepEqual(run.origin, { file, symbol: save.symbol });

      assert.deepEqual(call(facts, "res").origin, run.origin);
    });
  });

  it(`respects contract annotations on factory and receiver aliases (${extension})`, () => {
    const ts = extension === "ts";

    const factory = ts
      ? "const contract: (flag: boolean) => Api = make;"
      : "/** @type {(flag: boolean) => Api} */\nconst contract = make;";

    const receiver = ts
      ? "const typed: Api = api;"
      : "/** @type {Api} */\nconst typed = api;";

    const code = `function save() {}
function remove() {}
function make(${arg}) { return flag ? { f1: save } : { f1: remove }; }
${ts ? "type Api = { f1: () => void };" : "/** @typedef {{ f1: () => void }} Api */"}
${factory}
const forwarded = contract;
const api = make(true);
${receiver}
const received = typed;
const { f1: run } = forwarded(true);
const { f1: invoke } = received;
run(); invoke();`;

    withFacts({ [file]: code }, (map) => {
      assertLocal(
        factsOf(map, file),
        file,
        ["run", "invoke"],
      );
    });
  });

  it(`does not infer an exact target after narrowing past an opaque return (${extension})`, () => {
    const source = `function save() {}
function remove() {}
function opaque() { return { f1: remove }; }
function load(${extension === "ts" ? "n: number" : "n"}) {
  if (n === 1) return { f1: save };
  if (n === 2) return {};
  return opaque();
}
const res = load(1);
if (res.f1) {
  const { f1: run } = res;
  run();
}`;

    withFacts({ [file]: source }, (map) => {
      assertPartialSave(factsOf(map, file), file);
    });
  });
}

it("resolves the only matching discriminant after destructuring", () => {
  const file = "entry.ts";

  const code = `function save() {}
function remove() {}
function make(flag: boolean) {
  return flag ? { kind: "a", f1: save } as const : { kind: "b", f1: remove } as const;
}
const res = make(true);
if (res.kind === "b") {
  const { f1: run } = res;
  run();
}`;

  withFacts({ [file]: code }, (map) => {
    const facts = factsOf(map, file);

    const run = invocation(facts, file);

    assert.deepEqual(run.origin, {
      file,
      symbol: functionDeclaration(facts, "remove").symbol,
    });
  });
});
