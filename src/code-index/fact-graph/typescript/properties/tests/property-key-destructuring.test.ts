import assert from "node:assert/strict";
import { it } from "node:test";
import {
  withFacts,
  factsOf,
  declaration,
  referenceAtMarker,
  assertContract,
} from "./property-key-fixture.ts";

it("follows nested destructuring keys through AST structure and preserves defaults", () => {
  const entry = `type Child = { handler: () => void };
type Outer = { child: Child };
const fallback = () => {};
export function nested({ child: { handler: localHandler = fallback } }: Outer) {
  localHandler();
}
export const options: Outer = { child: { handler: fallback } };
const { child: { handler: rebound } } = options;
rebound();`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    for (const [name, owner, marker] of [
      ["child", "Outer", "{ child: { handler: localHandler"],
      ["handler", "Child", "{ handler: localHandler"],
      ["child", "Outer", "{ child: { handler: fallback"],
      ["handler", "Child", "{ handler: fallback"],
      ["child", "Outer", "{ child: { handler: rebound"],
      ["handler", "Child", "{ handler: rebound"],
    ]) {
      assert.ok(name && owner && marker);

      assertContract(
        referenceAtMarker(
          facts,
          entry,
          marker,
          name,
          true,
        ),
        declaration(
          facts,
          name,
          owner,
        ),
        "entry.ts",
      );
    }

    const local = declaration(facts, "localHandler");

    assert.deepEqual(
      facts.find((fact) => fact.role === "call" && fact.name === "localHandler")
        ?.origin,
      { file: "entry.ts", symbol: local.symbol },
    );

    assert.deepEqual(
      referenceAtMarker(
        facts,
        entry,
        "= fallback }",
        "fallback",
        false,
      ).origin,
      { file: "entry.ts", symbol: declaration(facts, "fallback").symbol },
    );

    assert.deepEqual(
      facts.find((fact) => fact.role === "call" && fact.name === "rebound")
        ?.origin,
      { file: "entry.ts", symbol: declaration(facts, "rebound").symbol },
    );
  });
});

it("resolves nested assignment destructuring against the typed source", () => {
  const entry = `type Child = { handler: () => void };
type Outer = { child: Child };
const callback = () => {};
const source: Outer = { child: { handler: callback } };
let local: () => void;
({ child: { handler: local = callback } } = source);
local();`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    for (const [name, owner, marker] of [
      ["child", "Outer", "({ child: { handler: local"],
      ["handler", "Child", "{ handler: local = callback"],
    ]) {
      assert.ok(name && owner && marker);

      assertContract(
        referenceAtMarker(
          facts,
          entry,
          marker,
          name,
          true,
        ),
        declaration(
          facts,
          name,
          owner,
        ),
        "entry.ts",
      );
    }

    assert.deepEqual(
      referenceAtMarker(
        facts,
        entry,
        "= callback } } = source",
        "callback",
        false,
      ).origin,
      { file: "entry.ts", symbol: declaration(facts, "callback").symbol },
    );

    const locals = facts.filter(
      (fact) => fact.role === "decl" && fact.name === "local",
    );

    assert.equal(locals.length, 1);
  });
});

it("resolves a nested assignment key from the source contract instead of its default value", () => {
  const entry = `type Nested = { handler: () => void };
type Other = { handler: () => void };
type Options = { nested?: Nested };
declare const options: Options;
declare const fallback: Other;
let handler: () => void;
({ nested: { handler } = fallback } = options);`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    assertContract(
      referenceAtMarker(
        facts,
        entry,
        "{ handler } = fallback",
        "handler",
        true,
      ),
      declaration(
        facts,
        "handler",
        "Nested",
      ),
      "entry.ts",
    );
  });
});
