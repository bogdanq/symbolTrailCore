import assert from "node:assert/strict";
import { it } from "node:test";
import {
  withFacts,
  memberAt,
  callAt,
  assertContract,
} from "./inline-type-fixture.ts";

it("resolves members in variable, return, generic argument and constraint annotations", () => {
  const code = `type Box<T> = { value: T };
function callback() {}
declare const direct: { directField: () => void };
declare const boxed: Box<{ boxedField: () => void }>;
export function make(): { returnedField: () => void } {
  return { returnedField: callback };
}
export function generic<T extends { genericField: () => void }>(value: T) {
  value.genericField();
}
export function run() {
  direct.directField();
  boxed.value.boxedField();
  make().returnedField();
}
export function unresolved(value: unknown) { value.missingField(); }`;

  withFacts(code, (facts) => {
    for (const [expression, marker] of [
      ["direct.directField()", "directField: () => void"],
      ["boxed.value.boxedField()", "boxedField: () => void"],
      ["make().returnedField()", "returnedField: () => void"],
      ["value.genericField()", "genericField: () => void"],
    ]) {
      assert.ok(expression && marker);

      assertContract(
        callAt(
          facts,
          code,
          expression,
        ),
        memberAt(
          facts,
          code,
          marker,
        ),
      );
    }

    const returnedKey = facts.find(
      (fact) =>
        fact.referenceKind === "property-key" && fact.name === "returnedField",
    );

    assert.ok(returnedKey);

    assertContract(
      returnedKey,
      memberAt(
        facts,
        code,
        "returnedField: () => void",
      ),
    );

    assert.equal(
      callAt(
        facts,
        code,
        "value.missingField()",
      ).origin,
      undefined,
    );
  });
});

it("keeps repeated anonymous member names in exact separate owners and scopes", () => {
  const code = `export function outer() {
  const first: { handler: () => string } = undefined!;
  const second: { handler: () => number } = undefined!;
  function nested(value: { handler: () => boolean }) { value.handler(); }
  first.handler();
  second.handler();
}`;

  withFacts(code, (facts) => {
    const members = [
      memberAt(
        facts,
        code,
        "handler: () => string",
      ),
      memberAt(
        facts,
        code,
        "handler: () => number",
      ),
      memberAt(
        facts,
        code,
        "handler: () => boolean",
      ),
    ] as const;

    assert.equal(new Set(members.map((member) => member.symbol)).size, 3);
    assert.equal(new Set(members.map((member) => member.parent)).size, 3);

    for (const member of members) {
      const owner = facts.find((fact) => fact.symbol === member.parent);

      assert.equal(owner?.declKind, "type");
    }

    for (const [expression, member] of [
      ["first.handler()", members[0]],
      ["second.handler()", members[1]],
      ["value.handler()", members[2]],
    ] as const) {
      assertContract(
        callAt(
          facts,
          code,
          expression,
        ),
        member,
      );
    }
  });
});
