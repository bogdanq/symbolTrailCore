import assert from "node:assert/strict";
import { it } from "node:test";
import {
  withFacts,
  memberAt,
  callAt,
  assertContract,
} from "./inline-type-fixture.ts";

it("resolves both calls to each named and inline parameter member", () => {
  const code = `type ZZ = { childForFieldName2: (param: string) => void };
export function named(spec: ZZ) {
  const alias = spec.childForFieldName2("alias");
  const name = spec.childForFieldName2("name");
  return alias ?? name ?? spec;
}
export function inline(spec: { childForFieldName2: (param: string) => void }) {
  const alias = spec.childForFieldName2("alias");
  const name = spec.childForFieldName2("name");
  return alias ?? name ?? spec;
}`;

  withFacts(code, (facts) => {
    const named = memberAt(
      facts,
      code,
      "childForFieldName2: (param",
    );

    const inline = memberAt(
      facts,
      code,
      "childForFieldName2: (param",
      code.indexOf("function inline"),
    );

    assert.equal(named.symbol, "entry.ts/ZZ//childForFieldName2/variable");
    assert.notEqual(inline.symbol, named.symbol);

    for (const [owner, target] of [
      ["named", named],
      ["inline", inline],
    ] as const) {
      const calls = facts.filter(
        (fact) =>
          fact.role === "call" &&
          fact.name === "childForFieldName2" &&
          fact.inFunction === owner,
      );

      assert.equal(calls.length, 2);

      for (const call of calls) assertContract(call, target);
    }
  });
});

it("resolves inline destructuring and argument keys while calls keep the parameter binding", () => {
  const code = `function callback() {}
function fallback() {}
export function consume({ handler: run = fallback }: { handler: () => void }) {
  run(); run();
}
consume({ handler: callback });`;

  withFacts(code, (facts) => {
    const member = memberAt(
      facts,
      code,
      "handler: () => void",
    );

    const parameter = facts.find(
      (fact) => fact.declKind === "parameter" && fact.name === "run",
    );

    assert.ok(parameter);
    assert.equal(parameter.origin, undefined);

    const keys = facts.filter((fact) => fact.referenceKind === "property-key");

    assert.equal(keys.length, 2);

    for (const key of keys) assertContract(key, member);

    const calls = facts.filter(
      (fact) => fact.role === "call" && fact.name === "run",
    );

    assert.equal(calls.length, 2);

    for (const call of calls) {
      assert.deepEqual(call.origin, {
        file: "entry.ts",
        symbol: parameter.symbol,
      });

      assert.equal(call.originResolution?.target, "binding");
      assert.deepEqual(call.binding, call.origin);
    }
  });
});

it("keeps inline method overloads, optional methods and nested members exact", () => {
  const code = `export function run(worker: {
  method(value: string): string;
  method(value: number): number;
  optional?(): void;
  optionalField?: () => void;
  nested: { handler: () => void };
}) {
  worker.method("text");
  worker.method(1);
  worker.optional?.();
  worker.optionalField?.();
  worker.nested.handler();
}`;

  withFacts(code, (facts) => {
    for (const [expression, marker] of [
      ['worker.method("text")', "method(value: string)"],
      ["worker.method(1)", "method(value: number)"],
      ["worker.optional?.()", "optional?(): void"],
      ["worker.optionalField?.()", "optionalField?: () => void"],
      ["worker.nested.handler()", "handler: () => void"],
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

    const overloads = facts.filter(
      (fact) => fact.declKind === "method" && fact.name === "method",
    );

    assert.equal(overloads.length, 2);
    const [first, second] = overloads;
    assert.ok(first && second);
    assert.notEqual(first.symbol, second.symbol);
  });
});
