import assert from "node:assert/strict";
import { it } from "node:test";
import { declaration, factsOf, withFacts } from "./property-key-fixture.ts";
import { call, possible } from "./returned-fixture.ts";

function branchSources(param: string) {
  return `const save = () => {};
const remove = () => {};
const archive = () => {};
export function choose(${param}) {
  function nested() { return { f1: archive }; }
  return flag ? { f1: save } : { f1: remove };
}
export const reversed = (${param}) => flag ? { f1: remove } : { f1: save };
export function separate(${param}) {
  if (flag) { return { f1: save }; }
  else { return { f1: remove }; }
}
export function early(${param}) {
  if (flag) return { f1: remove };
  return { f1: save };
}
export function select(${param}) {
  switch (flag) {
    case 0:
    case 1: return { f1: save };
    case 2: return { f1: remove };
    default: return { f1: archive };
  }
}
export function withBreak(${param}) {
  switch (flag) {
    case 1: break;
    case 2: return { f1: save };
    default: throw new Error();
  }
  return { f1: remove };
  return { f1: archive };
}
export function stable(${param}) {
  if (flag) return { f1: save };
  return { f1: save };
}`;
}

for (const extension of ["js", "ts"]) {
  const param = extension === "ts" ? "flag: number" : "flag";

  it(`collects factory results independently of branch order and nested functions (${extension})`, () => {
    const file = `factory.${extension}`;
    const entry = `entry.${extension}`;

    withFacts(
      {
        [file]: branchSources(param),
        [entry]: `import { choose as make, reversed, separate, early, select, stable, withBreak } from "./${file}";
const a = make(1), b = reversed(2), c = separate(0), d = early(3), e = select(1), f = stable(0);
const g = withBreak(2), h = make(0);
a.f1(); b.f1(); c.f1(); d.f1(); e.f1(); f.f1(); g.f1(); h["f1"](); make(0).f1();`,
      },
      (map) => {
        const facts = factsOf(map, entry);
        const source = factsOf(map, file);

        const symbol = (name: string) => declaration(source, name).symbol;

        const pair = [symbol("save"), symbol("remove")].sort();

        for (const object of ["a", "b", "c", "d", "g", "h", "make"]) {
          assert.deepEqual(possible(call(facts, object)), pair);
        }

        assert.deepEqual(
          possible(call(facts, "e")),
          [...pair, symbol("archive")].sort(),
        );

        const exact = call(facts, "f");
        assert.deepEqual(exact.origin, { file, symbol: symbol("save") });
        assert.equal(exact.targetCandidates, undefined);
      },
    );
  });

  it(`distinguishes known absence from an unknown branch (${extension})`, () => {
    const file = `entry.${extension}`;

    withFacts(
      {
        [file]: `const save = () => {};
function opaque() { return { f1: () => {} }; }
function partial(${param}) {
  if (flag) return { f1: save };
  return opaque();
}
function missing(${param}) {
  switch (flag) { case 1: return { f1: save }; }
}
const a = partial(1), b = missing(2);
a.f1(); b?.f1();`,
      },
      (map) => {
        const facts = factsOf(map, file);
        const target = declaration(facts, "save");

        assert.deepEqual(possible(call(facts, "a"), false), [target.symbol]);
        assert.deepEqual(possible(call(facts, "b")), [target.symbol]);
      },
    );
  });

  it(`preserves explicit factory contracts and distinguishes same-name functions (${extension})`, () => {
    const file = `api.${extension}`;
    const typed = extension === "ts";
    const annotation = typed ? ": { f1: () => void }" : "";
    const doc = typed ? "" : "/** @returns {{ f1: () => void }} */";

    withFacts(
      {
        [file]: `const save = () => {};
const remove = () => {};
${doc}
function contracted(${param})${annotation} {
  return flag ? { f1: save } : { f1: remove };
}
function scoped(${param}) {
  if (flag) {
    const f1 = () => {};
    return { f1 };
  }
  const f1 = () => {};
  return { f1 };
}
const first = contracted(0);
const second = scoped(1);
first.f1();
second.f1();`,
      },
      (map) => {
        const facts = factsOf(map, file);
        const contracted = call(facts, "first");
        assert.equal(contracted.targetCandidates, undefined);

        assert.equal(
          contracted.originResolution?.target,
          typed ? "contract" : undefined,
        );

        const functions = facts
          .filter((fact) => fact.declKind === "function" && fact.name === "f1")
          .map((fact) => fact.symbol)
          .sort();

        assert.equal(new Set(functions).size, 2);
        assert.deepEqual(possible(call(facts, "second")), functions);
      },
    );
  });
}
