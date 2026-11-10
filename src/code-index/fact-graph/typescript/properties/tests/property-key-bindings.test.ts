/** Контрактный ключ не отменяет затенение внешней функции локальным параметром. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";
import type { Fact } from "../../../model/types.ts";

function assertParameterCall(
  facts: Fact[],
  parameter: Fact,
  file: string,
): void {
  const call = facts.find(
    (fact) => fact.role === "call" && fact.name === "handler",
  );

  assert.ok(call);

  assert.deepEqual(call.origin, {
    file,
    symbol: parameter.symbol,
  });

  assert.equal(call.originResolution?.target, "binding");
  assert.deepEqual(call.binding, call.origin);
}

function assertContractKeys(facts: Fact[], contract: Fact): void {
  const keys = facts.filter((fact) => fact.referenceKind === "property-key");

  assert.equal(keys.length, 2);

  for (const key of keys) {
    assert.deepEqual(key.origin, {
      file: "contracts.ts",
      symbol: contract.symbol,
    });

    assert.equal(key.originResolution?.target, "contract");
  }
}

for (const extension of ["js", "ts"]) {
  it(`keeps same-name contract, parameter and callback targets separate (${extension})`, () => {
    const annotation = extension === "ts" ? ": Options" : "";

    const type =
      extension === "ts"
        ? 'import type { Options } from "./contracts.ts";'
        : '/** @param {import("./contracts.ts").Options} options */';

    const source = `export const handler = () => {};
${type}
export function consume({ handler }${annotation}) { handler(); }
consume({ handler });`;

    withFixture(
      {
        "contracts.ts": "export type Options = { handler: () => void };",
        [`entry.${extension}`]: source,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap[`entry.${extension}`]?.facts;
        assert.ok(facts);

        const callback = facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === "handler" &&
            fact.declKind === "function",
        );

        const parameter = facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === "handler" &&
            fact.declKind === "parameter",
        );

        const contract = factsMap["contracts.ts"]?.facts.find(
          (fact) => fact.role === "decl" && fact.name === "handler",
        );

        assert.ok(callback && parameter && contract);

        assertParameterCall(
          facts,
          parameter,
          `entry.${extension}`,
        );

        assertContractKeys(facts, contract);

        const value = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "handler" &&
            fact.referenceKind == null,
        );

        assert.deepEqual(value?.origin, {
          file: `entry.${extension}`,
          symbol: callback.symbol,
        });
      },
    );
  });
}

for (const extension of ["js", "ts"]) {
  it(`preserves aliases that shadow an enclosing parameter (${extension})`, () => {
    withFixture(
      {
        [`entry.${extension}`]: `function callback() {}
export function outer(handler) {
  function nested() { const handler = callback; handler(); }
  nested();
}`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]?.facts;
        assert.ok(facts);

        const callback = facts.find(
          (fact) => fact.role === "decl" && fact.name === "callback",
        );

        assert.ok(callback);

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "handler",
        );

        assert.deepEqual(call?.origin, {
          file: `entry.${extension}`,
          symbol: callback.symbol,
        });
      },
    );
  });
}
