import assert from "node:assert/strict";
import { it } from "node:test";
import {
  withFacts,
  factsOf,
  declaration,
  namePosition,
  referenceAt,
  referenceAtMarker,
  assertContract,
} from "./property-key-fixture.ts";

it("uses an existing library card for an external contextual property", () => {
  const entry = `import type { Options } from "outside";
export const enabled = true;
export const options: Options = { enabled };`;

  withFacts(
    {
      "node_modules/outside/package.json":
        '{"name":"outside","types":"index.d.ts"}',
      "node_modules/outside/index.d.ts":
        "export interface Options { enabled: boolean; }",
      "entry.ts": entry,
    },
    (factsMap) => {
      const facts = factsOf(factsMap, "entry.ts");

      const start = namePosition(
        entry,
        "{ enabled };",
        "enabled",
      );

      const key = referenceAt(
        facts,
        entry,
        start,
        "enabled",
        true,
      );

      assert.equal(key.origin, undefined);
      assert.equal(key.lib?.pkg, "outside");
      assert.equal(key.lib?.name, "enabled");
      assert.ok(key.lib?.i != null);

      assert.deepEqual(
        referenceAt(
          facts,
          entry,
          start,
          "enabled",
          false,
        ).origin,
        { file: "entry.ts", symbol: declaration(facts, "enabled").symbol },
      );
    },
  );
});

it("keeps different declarations behind a union property unresolved", () => {
  const entry = `type First = { handler: () => void };
type Second = { handler: () => void };
const callback = () => {};
function consume(options: First | Second) {}
consume({ handler: callback });`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    const key = referenceAtMarker(
      facts,
      entry,
      "{ handler: callback }",
      "handler",
      true,
    );

    assert.equal(key.origin, undefined);
    assert.equal(key.lib, undefined);
  });
});

it("resolves inline keys without replacing their local parameter binding", () => {
  const entry = `const callback = () => {};
function consume({ handler }: { handler: () => void }) { handler(); }
consume({ handler: callback });`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    const member = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.declKind === "variable" &&
        fact.span_start === entry.indexOf("handler: () => void"),
    );

    const parameter = facts.find(
      (fact) => fact.declKind === "parameter" && fact.name === "handler",
    );

    assert.ok(member && parameter);
    assert.equal(parameter.origin, undefined);

    for (const marker of ["{ handler }: { handler", "{ handler: callback }"]) {
      const key = referenceAtMarker(
        facts,
        entry,
        marker,
        "handler",
        true,
      );

      assertContract(
        key,
        member,
        "entry.ts",
      );

      assert.equal(key.lib, undefined);
    }

    const call = facts.find(
      (fact) => fact.role === "call" && fact.name === "handler",
    );

    assert.deepEqual(call?.origin, {
      file: "entry.ts",
      symbol: parameter.symbol,
    });

    assert.equal(call?.originResolution?.target, "binding");

    assert.deepEqual(
      referenceAtMarker(
        facts,
        entry,
        "{ handler: callback }",
        "callback",
        false,
      ).origin,
      { file: "entry.ts", symbol: declaration(facts, "callback").symbol },
    );
  });
});
