import assert from "node:assert/strict";
import type { Fact } from "../../../model/types.ts";
import { functionDeclaration } from "./property-key-fixture.ts";

export function call(facts: Fact[], object: string | undefined, name = "f1") {
  const found = facts.find(
    (fact) =>
      fact.role === "call" && fact.object === object && fact.name === name,
  );

  assert.ok(found, object ? `${object}.${name}` : name);

  return found;
}

export function possible(
  fact: Fact,
  complete = true,
  binding?: Fact["binding"],
) {
  assert.equal(fact.origin, undefined);
  assert.equal(fact.originResolution, undefined);
  assert.deepEqual(fact.binding, binding);
  assert.equal(fact.lib, undefined);
  assert.equal(fact.targetCandidates?.reason, "union");
  assert.equal(fact.targetCandidates.complete, complete);

  return fact.targetCandidates.targets
    .map((target) => {
      assert.equal(target.kind, "indexed");
      assert.equal(target.target, "declaration");

      return target.symbol;
    })
    .sort();
}

export function returnedFixture(facts: Fact[], file: string) {
  function targets(...names: string[]) {
    return names.map((name) => functionDeclaration(facts, name).symbol).sort();
  }

  function binding(name: string) {
    // У свойства внутри фабрики может быть то же имя, что у переменной снаружи.
    const local = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.declKind === "variable" &&
        fact.name === name &&
        !fact.inFunction,
    );

    assert.ok(local, name);

    return { file, symbol: local.symbol };
  }

  function localCall(name: string) {
    return call(
      facts,
      undefined,
      name,
    );
  }

  function candidates(site: Fact | string, complete = true) {
    const use = typeof site === "string" ? localCall(site) : site;

    return possible(
      use,
      complete,
      binding(use.name),
    );
  }

  return { targets, binding, localCall, candidates };
}
