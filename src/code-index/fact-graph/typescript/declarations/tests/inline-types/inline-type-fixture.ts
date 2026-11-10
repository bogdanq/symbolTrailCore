import assert from "node:assert/strict";
import { withFixture } from "../../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../../lang/index.ts";
import { buildFactsMap } from "../../../../builder/build.ts";
import type { Fact } from "../../../../model/types.ts";

export function withFacts(code: string, check: (facts: Fact[]) => void): void {
  withFixture({ "entry.ts": code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    const entry = buildFactsMap(fileMap)["entry.ts"];
    assert.ok(entry, "факты entry.ts");

    check(entry.facts);
  });
}

export function memberAt(
  facts: Fact[],
  code: string,
  marker: string,
  from = 0,
): Fact {
  const start = code.indexOf(marker, from);

  assert.ok(start >= 0, marker);

  const member = facts.find(
    (fact) =>
      fact.role === "decl" &&
      (fact.declKind === "variable" || fact.declKind === "method") &&
      fact.span_start === start,
  );

  assert.ok(member, marker);

  return member;
}

export function callAt(facts: Fact[], code: string, expression: string): Fact {
  const call = facts.find(
    (fact) =>
      fact.role === "call" && fact.call_start === code.indexOf(expression),
  );

  assert.ok(call, expression);

  return call;
}

export function assertContract(reference: Fact, target: Fact): void {
  assert.deepEqual(reference.origin, {
    file: "entry.ts",
    symbol: target.symbol,
  });

  assert.equal(reference.originResolution?.target, "contract");
}
