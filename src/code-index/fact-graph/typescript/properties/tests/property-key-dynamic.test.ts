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

for (const extension of ["js", "jsx"]) {
  it(`keeps untyped keys apart from a same-name local value (${extension})`, () => {
    const entry = `const handler = () => {};
export const object = { handler: handler };
export const shorthand = { handler };`;

    withFacts({ [`entry.${extension}`]: entry }, (factsMap) => {
      const facts = factsOf(factsMap, `entry.${extension}`);
      const callback = declaration(facts, "handler");

      const keyStart = namePosition(
        entry,
        "{ handler: handler }",
        "handler",
      );

      const key = referenceAt(
        facts,
        entry,
        keyStart,
        "handler",
        true,
      );

      assert.notEqual(key.origin?.symbol, callback.symbol);

      assert.deepEqual(
        referenceAt(
          facts,
          entry,
          keyStart + "handler: ".length,
          "handler",
          false,
        ).origin,
        { file: `entry.${extension}`, symbol: callback.symbol },
      );

      const shorthandStart = namePosition(
        entry,
        "{ handler };",
        "handler",
      );

      const shorthandKey = referenceAt(
        facts,
        entry,
        shorthandStart,
        "handler",
        true,
      );

      assert.notEqual(shorthandKey.origin?.symbol, callback.symbol);

      assert.deepEqual(
        referenceAt(
          facts,
          entry,
          shorthandStart,
          "handler",
          false,
        ).origin,
        { file: `entry.${extension}`, symbol: callback.symbol },
      );
    });
  });
}

for (const extension of ["js", "ts"]) {
  it(`does not use a computed identifier's spelling as a nested property name (${extension})`, () => {
    const source =
      extension === "ts"
        ? 'import type { Outer } from "./contracts.ts";\ndeclare const source: Outer;'
        : '/** @type {import("./contracts.ts").Outer} */\nconst source = null;';

    const entry = `${source}
const key = "actual";
let dynamic, wrapped, literal;
({ [key]: { handler: dynamic } } = source);
({ [(key)]: { handler: wrapped } } = source);
({ ["actual"]: { handler: literal } } = source);`;

    withFacts(
      {
        "contracts.ts": `export type Good = { handler: () => void };
export type Wrong = { handler: () => void };
export type Outer = { actual: Good; key: Wrong };`,
        [`entry.${extension}`]: entry,
      },
      (factsMap) => {
        const facts = factsOf(factsMap, `entry.${extension}`);

        for (const marker of ["handler: dynamic", "handler: wrapped"]) {
          const reference = referenceAtMarker(
            facts,
            entry,
            marker,
            "handler",
            true,
          );

          assert.equal(reference.origin, undefined);
          assert.equal(reference.lib, undefined);
        }

        assertContract(
          referenceAtMarker(
            facts,
            entry,
            "handler: literal",
            "handler",
            true,
          ),
          declaration(
            factsOf(factsMap, "contracts.ts"),
            "handler",
            "Good",
          ),
          "contracts.ts",
        );
      },
    );
  });
}
