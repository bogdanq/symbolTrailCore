/** Ошибка одного контрактного ключа видна вызывающему и не прерывает остальные. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker } from "../../../../ts-runtime/sync.ts";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";
import type { Fact } from "../../../model/types.ts";

const SOURCE = `type Options = {
  first: () => void;
  second: () => void;
};
const callback = () => {};
export const options: Options = { first: callback, second: callback };`;

function assertLaterKeyResolved(facts: Fact[]): void {
  const first = facts.find(
    (fact) => fact.referenceKind === "property-key" && fact.name === "first",
  );

  const second = facts.find(
    (fact) => fact.referenceKind === "property-key" && fact.name === "second",
  );

  const declaration = facts.find(
    (fact) => fact.role === "decl" && fact.name === "second",
  );

  assert.ok(first && second && declaration);
  assert.equal(first.origin, undefined);

  assert.deepEqual(second.origin, {
    file: "entry.ts",
    symbol: declaration.symbol,
  });

  assert.equal(second.originResolution?.target, "contract");
}

it("reports a failed property query and resolves later keys", (test) => {
  const warnings: { message: string; type?: string }[] = [];
  const getPropertyOfType = Checker.prototype.getPropertyOfType;

  test.mock.method(
    Checker.prototype,
    "getPropertyOfType",
    function (this: Checker, ...args: Parameters<typeof getPropertyOfType>) {
      if (args[1] === "first") throw new Error("property unavailable");

      return getPropertyOfType.apply(this, args);
    },
  );

  test.mock.method(
    process,
    "emitWarning",
    (warning: string | Error, options?: { type?: string }) => {
      warnings.push({
        message: warning instanceof Error ? warning.message : warning,
        type: options?.type,
      });
    },
  );

  withFixture({ "entry.ts": SOURCE }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const facts = buildFactsMap(fileMap)["entry.ts"]?.facts;
    assert.ok(facts);
    assertLaterKeyResolved(facts);
  });

  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.type, "TypeScriptOriginWarning");

  assert.match(
    warnings[0]?.message ?? "",
    /entry\.ts:6 \(first\): property unavailable/,
  );
});
