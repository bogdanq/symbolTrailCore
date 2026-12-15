import assert from "node:assert/strict";
import type { Fact } from "../../../model/types.ts";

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
