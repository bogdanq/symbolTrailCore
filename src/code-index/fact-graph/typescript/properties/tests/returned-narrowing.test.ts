import assert from "node:assert/strict";
import { it } from "node:test";
import { declaration, factsOf, withFacts } from "./property-key-fixture.ts";
import { call, possible } from "./returned-fixture.ts";

it("respects discriminants even when a factory delegates one return", () => {
  const file = "narrowing.ts";

  withFacts(
    {
      [file]: `const save = () => {};
const remove = () => {};
const archive = () => {};
function opaque() { return { kind: "d", f1: archive } as const; }
function make(n: number) {
  if (n === 1) return { kind: "a", f1: save } as const;
  if (n === 2) return { kind: "b", f1: remove } as const;
  return opaque();
}
const first = make(1), second = make(2), third = make(3);
if (first.kind === "a") first.f1();
if (second.kind === "b") second.f1();
if (third.kind === "d") third.f1();`,
    },
    (map) => {
      const facts = factsOf(map, file);

      for (const [object, name] of [
        ["first", "save"],
        ["second", "remove"],
        ["third", "archive"],
      ] as const) {
        assert.deepEqual(call(facts, object).origin, {
          file,
          symbol: declaration(facts, name).symbol,
        });
      }
    },
  );
});

for (const extension of ["js", "ts"]) {
  const param = extension === "ts" ? "flag: number" : "flag";

  it(`isolates optional keys of unrelated factories and respects narrowing (${extension})`, () => {
    const sources = [
      "if (flag) return { f2: save }; return { f1: remove };",
      "switch (flag) { case 1: return { f2: save }; default: return { f1: remove }; }",
      "return flag ? { f2: save } : { f1: remove };",
    ];

    const files = Object.fromEntries(
      sources.map((statement, index) => [
        `${index}.${extension}`,
        `export function pick${index}(${param}) {
  const save = () => {};
  const remove = () => {};
  ${statement}
}
const result = pick${index}(0);
result.f1?.(); result.f2?.();
const guarded = pick${index}(1);
if (guarded.f1) guarded.f1();`,
      ]),
    );

    withFacts(files, (maps) => {
      for (const file of Object.keys(files)) {
        const facts = factsOf(maps, file);

        for (const [key, name] of [
          ["f1", "remove"],
          ["f2", "save"],
        ] as const) {
          const target = declaration(facts, name);

          const usage = call(
            facts,
            "result",
            key,
          );

          assert.deepEqual(possible(usage), [target.symbol]);
        }

        assert.deepEqual(call(facts, "guarded").origin, {
          file,
          symbol: declaration(facts, "remove").symbol,
        });
      }
    });
  });

  it(`narrows only distinct returned objects and ignores nested returns in loops (${extension})`, () => {
    const file = `guard.${extension}`;
    const assertion = extension === "ts" ? " as const" : "";

    withFacts(
      {
        [file]: `const save = () => {};
const remove = () => {};
function choose(${param}) {
  switch (flag) {
    case 1: return { f1: save };
    case 2: return { f1: remove };
  }
}
function optional(${param}) {
  if (flag === 1) return { f1: save };
  if (flag === 2) return { f1: remove };
  return {};
}
function constant(${param}) {
  return flag ? { f1: save }${assertion} : { f1: remove }${assertion};
}
function one(${param}) {
  for (let i=0; i<flag; ++i) {
    const nested = () => { return { f1: remove }; };
    nested();
  }
  try { save(); } catch {}
  return { f1: save };
}
const a = choose(2), b = choose(2), c = optional(2), d = constant(0), e = one(1);
if (a) a.f1();
if (b?.f1) b.f1();
if (c.f1) c.f1();
d.f1();
e.f1();`,
      },
      (map) => {
        const facts = factsOf(map, file);
        const save = declaration(facts, "save");
        const remove = declaration(facts, "remove");

        for (const object of ["a", "b", "c", "d"]) {
          assert.deepEqual(
            possible(call(facts, object)),
            [save.symbol, remove.symbol].sort(),
          );
        }

        assert.deepEqual(call(facts, "e").origin, {
          file,
          symbol: save.symbol,
        });

        assert.ok(call(facts, "e").binding);
      },
    );
  });
}
