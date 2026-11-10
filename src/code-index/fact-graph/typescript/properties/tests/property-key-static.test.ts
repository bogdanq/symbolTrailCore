import assert from "node:assert/strict";
import { it } from "node:test";
import {
  withFacts,
  factsOf,
  declaration,
  referenceAtMarker,
  assertContract,
} from "./property-key-fixture.ts";

it("resolves static quoted, numeric, computed and method keys to their contract members", () => {
  const entry = `type Contract = {
  "quoted-key": () => void;
  7: () => void;
  computed: () => void;
  method(): void;
};
const callback = () => {};
export const object: Contract = {
  "quoted-key": callback,
  7: callback,
  ["computed"]: callback,
  method() {},
};`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    for (const [name, declarationName, marker] of [
      ["quoted-key", '"quoted-key"', '"quoted-key": callback'],
      ["7", "7", "7: callback"],
      ["computed", "computed", '["computed"]: callback'],
      ["method", "method", "method() {}"],
    ]) {
      assert.ok(name && declarationName && marker);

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
          declarationName,
          "Contract",
        ),
        "entry.ts",
      );
    }

    assert.ok(
      facts.some(
        (fact) =>
          fact.role === "decl" &&
          fact.name === "method" &&
          fact.inClass !== "Contract",
      ),
    );
  });
});

it("resolves static computed keys through TypeScript assertion wrappers", () => {
  const entry = `type Options = { handler: () => void };
const callback = () => {};
export const object: Options = { [("handler" as const)]: callback };`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    assertContract(
      referenceAtMarker(
        facts,
        entry,
        '[("handler" as const)]',
        "handler",
        true,
      ),
      declaration(
        facts,
        "handler",
        "Options",
      ),
      "entry.ts",
    );
  });
});
